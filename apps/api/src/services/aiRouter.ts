/**
 * aiRouter — tutta la logica di risparmio sui costi AI in un solo posto:
 *  1. Cache KV (TTL 6-12h): ricerche identiche servite a costo zero.
 *  2. Scelta modello per complessità: Flash-Lite per domande e ricerche semplici,
 *     Flash solo per richieste complesse.
 *  3. Fallback automatico su rate limit / errori 5xx, con "cooldown" del modello in KV
 *     così le richieste successive saltano subito il modello saturo.
 *  4. Google Search Grounding SOLO quando servono prezzi live o prodotti appena usciti.
 *  5. Budget giornaliero: oltre la soglia si forza Flash-Lite senza grounding.
 *  6. Log costi in D1 (ai_cost_log) in background (waitUntil).
 */
import { CACHE_TTL_MAX_SEC, CACHE_TTL_MIN_SEC } from "@duopick/shared";
import type { Bindings } from "../env";
import { GeminiError, generateJson, type GeminiResult, type ThinkingLevel } from "./gemini";

export type Tier = "lite" | "flash";
export type Complexity = "simple" | "complex";
export type Phase = "analyze" | "recommend";

export interface RouteDecision {
  tier: Tier;
  complexity: Complexity;
  grounding: boolean;
  /** Motivi leggibili (finiscono nei log, utili per tarare le euristiche). */
  reasons: string[];
}

/* ------------------------------------------------------------------ */
/* Modelli                                                             */
/* ------------------------------------------------------------------ */

/**
 * Default verificati sulla documentazione Gemini (dic 2026): i modelli 2.5 sono
 * limitati a chi li usava già, per i nuovi progetti Google indica 3.5 Flash-Lite e 3.8 Flash.
 * Sovrascrivibili con GEMINI_MODEL_LITE / GEMINI_MODEL_FLASH / GEMINI_MODEL_FALLBACKS.
 */
export const DEFAULT_MODEL_LITE = "gemini-3.5-flash-lite";
export const DEFAULT_MODEL_FLASH = "gemini-3.8-flash";
export const DEFAULT_FALLBACKS = ["gemini-3.1-flash-lite", "gemini-3.6-flash"];

export function modelChain(env: Partial<Pick<Bindings, "GEMINI_MODEL_LITE" | "GEMINI_MODEL_FLASH" | "GEMINI_MODEL_FALLBACKS">>, tier: Tier): string[] {
  const lite = env.GEMINI_MODEL_LITE?.trim() || DEFAULT_MODEL_LITE;
  const flash = env.GEMINI_MODEL_FLASH?.trim() || DEFAULT_MODEL_FLASH;
  const fallbacks = env.GEMINI_MODEL_FALLBACKS
    ? env.GEMINI_MODEL_FALLBACKS.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_FALLBACKS;
  // Lite: resta sui modelli economici; usa Flash solo come ultima spiaggia.
  // Flash: se saturo scende ai fallback e poi a Lite (meglio una risposta un po' meno accurata che un errore).
  const chain = tier === "lite" ? [lite, ...fallbacks.filter((m) => m.includes("lite")), flash] : [flash, ...fallbacks, lite];
  return [...new Set(chain)];
}

/* ------------------------------------------------------------------ */
/* Prezzi e costi                                                      */
/* ------------------------------------------------------------------ */

interface Price {
  in: number; // USD per 1M token input
  out: number; // USD per 1M token output (thinking incluso)
}

/** Listino indicativo (ai.google.dev/pricing, dic 2026). Override con GEMINI_PRICING. Ordine: dal più specifico. */
const DEFAULT_PRICING: [prefix: string, price: Price][] = [
  ["gemini-2.5-flash-lite", { in: 0.1, out: 0.4 }],
  ["gemini-2.5-flash", { in: 0.3, out: 2.5 }],
  ["gemini-3.1-flash-lite", { in: 0.25, out: 1.5 }],
  ["gemini-3.5-flash-lite", { in: 0.25, out: 1.5 }],
  ["gemini-3.5-flash", { in: 1.5, out: 9.0 }],
];
const FALLBACK_LITE: Price = { in: 0.25, out: 1.5 };
const FALLBACK_FLASH: Price = { in: 1.5, out: 9.0 };
/** $14 / 1000 query di ricerca (oltre le 5.000 gratuite al mese, che qui non scaliamo: stima prudente). */
export const GROUNDING_USD_PER_QUERY = 0.014;

export function priceFor(model: string, overrideJson?: string): Price {
  if (overrideJson) {
    try {
      const o = JSON.parse(overrideJson) as Record<string, Price>;
      if (o[model]) return o[model];
    } catch {
      /* JSON non valido: ignora */
    }
  }
  const hit = DEFAULT_PRICING.find(([p]) => model.startsWith(p));
  if (hit) return hit[1];
  return model.includes("lite") ? FALLBACK_LITE : FALLBACK_FLASH;
}

export function costMicros(model: string, usage: GeminiResult<unknown>["usage"], overrideJson?: string): number {
  const p = priceFor(model, overrideJson);
  const usd = (usage.inputTokens * p.in + usage.outputTokens * p.out) / 1_000_000 + usage.searchQueries * GROUNDING_USD_PER_QUERY;
  return Math.round(usd * 1_000_000);
}

/* ------------------------------------------------------------------ */
/* Decisione di routing                                                */
/* ------------------------------------------------------------------ */

const LIVE_DATA_RE =
  /\b(prezz[oi] (attual|oggi|aggiornat)|offert[ae] (di )?oggi|black friday|cyber monday|prime day|appena uscit|nuovo modello|ultimo modello|ultima generazione|just (released|launched)|latest model|new release|newest|reci[eé]n (salido|lanzado)|[uú]ltimo modelo|neuestes? modell|dernier mod[eè]le|lan[cç]amento|pre-?order|preordin)/i;
const COMPARE_RE = /\b(vs\.?|versus|oppure|o meglio|confronto|compar|differenz|unterschied|diff[eé]rence|diferencia)\b/i;

export interface DecideInput {
  phase: Phase;
  query: string;
  /** Valutazioni del modello Flash-Lite in fase 1. */
  modelSaysComplex?: boolean;
  modelSaysLiveData?: boolean;
  answersCount?: number;
  budgetExceeded?: boolean;
  now?: Date;
}

export function decideRoute(i: DecideInput): RouteDecision {
  const reasons: string[] = [];
  if (i.phase === "analyze") {
    return { tier: "lite", complexity: "simple", grounding: false, reasons: ["phase1: always lite, no grounding"] };
  }

  const words = i.query.trim().split(/\s+/).length;
  let complex = false;
  if (i.modelSaysComplex) (complex = true), reasons.push("model: complex");
  if (COMPARE_RE.test(i.query)) (complex = true), reasons.push("comparison in query");
  if (words > 14) (complex = true), reasons.push(`long query (${words} words)`);
  if ((i.answersCount ?? 0) >= 4 && words > 6) (complex = true), reasons.push("many constraints");

  // Grounding: prezzi live o prodotti recenti. Un anno >= anno corrente nel testo è un forte segnale.
  const year = (i.now ?? new Date()).getUTCFullYear();
  const mentionsRecentYear = [...i.query.matchAll(/\b(20\d{2})\b/g)].some((m) => Number(m[1]) >= year);
  let grounding = false;
  if (i.modelSaysLiveData) (grounding = true), reasons.push("model: needs live data");
  if (LIVE_DATA_RE.test(i.query)) (grounding = true), reasons.push("live-data keywords");
  if (mentionsRecentYear) (grounding = true), reasons.push("mentions current/future year");

  if (i.budgetExceeded) {
    if (complex || grounding) reasons.push("daily budget exceeded: forced lite, no grounding");
    return { tier: "lite", complexity: complex ? "complex" : "simple", grounding: false, reasons };
  }
  return { tier: complex ? "flash" : "lite", complexity: complex ? "complex" : "simple", grounding, reasons };
}

/* ------------------------------------------------------------------ */
/* Cache KV                                                            */
/* ------------------------------------------------------------------ */

export function ttlFor(opts: { liveData: boolean }): number {
  // Risultati con prezzi live invecchiano prima.
  return opts.liveData ? CACHE_TTL_MIN_SEC : CACHE_TTL_MAX_SEC;
}

export async function cacheGet<T>(kv: KVNamespace, key: string): Promise<T | null> {
  try {
    return await kv.get<T>(key, "json");
  } catch {
    return null;
  }
}

export async function cachePut(kv: KVNamespace, key: string, value: unknown, ttlSec: number): Promise<void> {
  await kv.put(key, JSON.stringify(value), { expirationTtl: Math.max(60, ttlSec) });
}

/* ------------------------------------------------------------------ */
/* Budget giornaliero (contatore approssimato in KV)                   */
/* ------------------------------------------------------------------ */

const spendKey = (day: string) => `spend:${day}`;

export async function isBudgetExceeded(env: Bindings, day: string): Promise<boolean> {
  const budget = Number(env.AI_DAILY_BUDGET_USD);
  if (!budget || budget <= 0) return false;
  const spent = Number((await env.CACHE.get(spendKey(day))) ?? 0);
  return spent >= budget * 1_000_000;
}

async function addSpend(env: Bindings, day: string, micros: number): Promise<void> {
  if (!micros || !Number(env.AI_DAILY_BUDGET_USD)) return;
  const k = spendKey(day);
  const cur = Number((await env.CACHE.get(k)) ?? 0);
  await env.CACHE.put(k, String(cur + micros), { expirationTtl: 2 * 86400 });
}

/* ------------------------------------------------------------------ */
/* Esecuzione con fallback                                             */
/* ------------------------------------------------------------------ */

export interface AiCallContext {
  env: Bindings;
  waitUntil: (p: Promise<unknown>) => void;
  userId: number;
  searchId: string | null;
  phase: Phase;
  day: string;
}

export interface AiCallRequest {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface AiCallResult<T> extends GeminiResult<T> {
  fallbackUsed: boolean;
  costMicros: number;
}

const COOLDOWN_SEC = 60; // minimo TTL KV

const thinkingFor = (tier: Tier): ThinkingLevel => (tier === "lite" ? "minimal" : "low");

export async function runAi<T>(ctx: AiCallContext, decision: RouteDecision, req: AiCallRequest): Promise<AiCallResult<T>> {
  const { env } = ctx;
  const chain = modelChain(env, decision.tier);
  const cooling = await Promise.all(chain.map((m) => env.CACHE.get(`cool:${m}`)));
  // Salta i modelli in cooldown, ma non svuotare mai la catena.
  const candidates = chain.filter((_, i) => !cooling[i]);
  const models = candidates.length ? candidates : chain;

  let lastErr: unknown;
  for (const [idx, model] of models.entries()) {
    const started = Date.now();
    const attempts: { grounding: boolean; schemaInPromptOnly: boolean }[] = decision.grounding
      ? // Structured output + Search è supportato da Gemini 3, ma se il modello lo rifiuta (400)
        // riproviamo con lo schema nel prompt e infine senza grounding.
        [
          { grounding: true, schemaInPromptOnly: false },
          { grounding: true, schemaInPromptOnly: true },
          { grounding: false, schemaInPromptOnly: false },
        ]
      : [{ grounding: false, schemaInPromptOnly: false }];

    for (const a of attempts) {
      try {
        const res = await generateJson<T>(env.GEMINI_API_KEY, {
          model,
          system: req.system,
          prompt: req.prompt,
          schema: req.schema,
          grounding: a.grounding,
          schemaInPromptOnly: a.schemaInPromptOnly,
          maxOutputTokens: req.maxOutputTokens,
          temperature: req.temperature,
          thinkingLevel: thinkingFor(decision.tier),
        });
        const micros = costMicros(model, res.usage, env.GEMINI_PRICING);
        const fallbackUsed = idx > 0 || model !== chain[0];
        ctx.waitUntil(
          Promise.all([
            logCost(ctx, { model, decision, grounded: a.grounding, fallbackUsed, usage: res.usage, micros, latencyMs: Date.now() - started }),
            addSpend(env, ctx.day, micros),
          ]),
        );
        return { ...res, grounded: a.grounding, fallbackUsed, costMicros: micros };
      } catch (e) {
        lastErr = e;
        const ge = e instanceof GeminiError ? e : null;
        ctx.waitUntil(
          logCost(ctx, { model, decision, grounded: a.grounding, fallbackUsed: idx > 0, micros: 0, latencyMs: Date.now() - started, error: (e as Error).message.slice(0, 300) }),
        );
        if (ge?.status === 400 && a.grounding) continue; // prova la variante successiva sullo stesso modello
        if (ge?.status === 429) ctx.waitUntil(env.CACHE.put(`cool:${model}`, "1", { expirationTtl: COOLDOWN_SEC }));
        if (ge && !ge.retryable && ge.status !== 502) throw e; // 400/401/403: inutile cambiare modello
        break; // passa al modello successivo
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("AI unavailable");
}

async function logCost(
  ctx: AiCallContext,
  r: {
    model: string;
    decision: RouteDecision;
    grounded: boolean;
    fallbackUsed: boolean;
    usage?: GeminiResult<unknown>["usage"];
    micros: number;
    latencyMs: number;
    error?: string;
  },
): Promise<void> {
  try {
    await ctx.env.DB.prepare(
      `INSERT INTO ai_cost_log (user_id, search_id, phase, model, complexity, grounding_used, fallback_used, cache_hit,
                                input_tokens, output_tokens, cost_usd_micros, latency_ms, error)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?12)`,
    )
      .bind(
        ctx.userId,
        ctx.searchId,
        ctx.phase,
        r.model,
        r.decision.complexity,
        r.grounded ? 1 : 0,
        r.fallbackUsed ? 1 : 0,
        r.usage?.inputTokens ?? 0,
        r.usage?.outputTokens ?? 0,
        r.micros,
        r.latencyMs,
        r.error ?? null,
      )
      .run();
  } catch (e) {
    console.error("ai_cost_log insert failed", e);
  }
}

/** Registra un cache hit (costo zero) per misurare il risparmio. */
export async function logCacheHit(ctx: AiCallContext): Promise<void> {
  try {
    await ctx.env.DB.prepare(
      `INSERT INTO ai_cost_log (user_id, search_id, phase, model, cache_hit, cost_usd_micros) VALUES (?1, ?2, ?3, 'cache', 1, 0)`,
    )
      .bind(ctx.userId, ctx.searchId, ctx.phase)
      .run();
  } catch (e) {
    console.error("ai_cost_log cache insert failed", e);
  }
}
