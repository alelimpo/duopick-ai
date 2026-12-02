/**
 * POST /analyze-query  (Fase 1: domande adattive, gratis ma richiede almeno 1 credito disponibile)
 * POST /recommend      (Fase 2: consuma 1 credito, restituisce 1 Nuovo + 1 Usato)
 * POST /share-bonus    (prepara la condivisione inline; il +1 arriva via webhook)
 */
import {
  MAX_QUERY_LENGTH,
  MAX_QUESTIONS,
  type AnalyzeQueryRequest,
  type AnalyzeQueryResponse,
  type LocaleSettings,
  type Question,
  type RecommendRequest,
  type RecommendResponse,
  type ShareBonusRequest,
  type ShareBonusResponse,
} from "@duopick/shared";
import { Hono, type Context } from "hono";
import type { AppEnv } from "../env";
import { getCreditsState } from "../lib/credits";
import { ApiException } from "../lib/errors";
import { normalizeQuery, sha256Hex, stableStringify } from "../lib/hash";
import { loadSession, saveSession, type SearchSession } from "../lib/session";
import { upsertTelegramUser, utcDay, type UserRow } from "../lib/users";
import { cacheGet, cachePut, decideRoute, logCacheHit, runAi, ttlFor, type AiCallContext } from "../services/aiRouter";
import { canSearch, consumeCredit, refundCredit, type CreditSource } from "../services/credits";
import { ANALYZE_SCHEMA, analyzePrompt, analyzeSystem, type AnalyzeOutput } from "../services/prompts";
import { runRecommend, type RecommendCore, type ResolvedAnswer } from "../services/recommend";

const ANALYZE_DAILY_LIMIT = 40; // anti-abuso: la fase 1 non consuma crediti
const CACHE_VERSION = "v1"; // incrementare quando cambiano prompt/schema per invalidare la cache

export const searchRoutes = new Hono<AppEnv>();

type C = Context<AppEnv>;

function cfCountry(c: C): string | null {
  return (c.req.raw as Request & { cf?: { country?: string } }).cf?.country ?? null;
}

function localeOf(u: UserRow): LocaleSettings {
  return { lang: u.lang, country: u.country, currency: u.currency } as LocaleSettings;
}

function aiCtx(c: C, userId: number, searchId: string | null, phase: "analyze" | "recommend"): AiCallContext {
  return {
    env: c.env,
    waitUntil: (p) => c.executionCtx.waitUntil(p),
    userId,
    searchId,
    phase,
    day: utcDay(),
  };
}

function sessionsKv(c: C): KVNamespace {
  return c.env.SESSIONS ?? c.env.CACHE;
}

/** Ripulisce le domande del modello: max 4, 2-5 opzioni, id univoci. */
export function sanitizeQuestions(qs: AnalyzeOutput["questions"] | undefined): Question[] {
  const seen = new Set<string>();
  const out: Question[] = [];
  for (const q of qs ?? []) {
    const id = (q.id || "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32) || `q${out.length + 1}`;
    if (seen.has(id) || !q.text) continue;
    const optIds = new Set<string>();
    const options = (q.options ?? [])
      .map((o, i) => ({
        id: (o.id || "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32) || `o${i + 1}`,
        label: String(o.label ?? "").trim().slice(0, 40),
      }))
      .filter((o) => o.label && !optIds.has(o.id) && optIds.add(o.id))
      .slice(0, 5);
    if (options.length < 2) continue;
    seen.add(id);
    out.push({ id, text: q.text.trim().slice(0, 140), options, allowMultiple: Boolean(q.allowMultiple) || undefined });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */

searchRoutes.post("/analyze-query", async (c) => {
  const body = await c.req.json<AnalyzeQueryRequest>().catch(() => null);
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (query.length < 2 || query.length > MAX_QUERY_LENGTH) {
    throw new ApiException(400, "bad_request", `query must be 2-${MAX_QUERY_LENGTH} characters`);
  }

  const user = await upsertTelegramUser(c.env.DB, c.get("tgUser"), cfCountry(c));
  if (user.is_banned) throw new ApiException(401, "unauthorized", "banned");
  const credits = await getCreditsState(c.env.DB, user);
  if (!canSearch(credits)) {
    return c.json({ error: "no_credits", message: "No searches left today", credits }, 402);
  }

  const day = utcDay();
  const rlKey = `rl:an:${user.id}:${day}`;
  const used = Number((await c.env.CACHE.get(rlKey)) ?? 0);
  if (used >= ANALYZE_DAILY_LIMIT) throw new ApiException(429, "rate_limited", "Too many searches today");
  c.executionCtx.waitUntil(c.env.CACHE.put(rlKey, String(used + 1), { expirationTtl: 86400 }));

  const locale = localeOf(user);
  const norm = normalizeQuery(query);
  const cacheKey = `an:${CACHE_VERSION}:${locale.lang}:${locale.country}:${await sha256Hex(norm)}`;
  const searchId = crypto.randomUUID();
  const ctx = aiCtx(c, user.id, null, "analyze");

  let analysis = await cacheGet<AnalyzeOutput>(c.env.CACHE, cacheKey);
  if (analysis) {
    c.executionCtx.waitUntil(logCacheHit(ctx));
  } else {
    const res = await runAi<AnalyzeOutput>(ctx, decideRoute({ phase: "analyze", query }), {
      system: analyzeSystem(locale, day),
      prompt: analyzePrompt(query),
      schema: ANALYZE_SCHEMA,
      maxOutputTokens: 900,
      temperature: 0.2,
    }).catch((e) => {
      throw new ApiException(502, "upstream_error", `AI unavailable: ${(e as Error).message.slice(0, 120)}`);
    });
    analysis = res.data;
    if (analysis?.isProductQuery) c.executionCtx.waitUntil(cachePut(c.env.CACHE, cacheKey, analysis, ttlFor({ liveData: false })));
  }

  if (!analysis?.isProductQuery) {
    throw new ApiException(400, "bad_request", "not_a_product");
  }

  const questions = sanitizeQuestions(analysis.questions);
  const session: SearchSession = {
    searchId,
    userId: user.id,
    query,
    normalizedQuery: (analysis.normalizedQuery || query).slice(0, 80),
    category: (analysis.category || "").slice(0, 40),
    complexity: analysis.complexity === "complex" ? "complex" : "simple",
    needsLiveData: Boolean(analysis.needsLiveData),
    questions,
    locale,
    createdAt: Date.now(),
  };

  await Promise.all([
    saveSession(sessionsKv(c), session),
    c.env.DB.prepare(
      `INSERT INTO searches (id, user_id, query, normalized_query, lang, country, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'questions')`,
    )
      .bind(searchId, user.id, query, session.normalizedQuery, locale.lang, locale.country)
      .run(),
  ]);

  const resp: AnalyzeQueryResponse = {
    searchId,
    normalizedQuery: session.normalizedQuery,
    category: session.category,
    questions,
    credits,
  };
  return c.json(resp);
});

/* ------------------------------------------------------------------ */

function resolveAnswers(session: SearchSession, raw: unknown): ResolvedAnswer[] {
  const answers = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: ResolvedAnswer[] = [];
  for (const q of session.questions) {
    const v = answers[q.id];
    const ids = (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((x): x is string => typeof x === "string");
    const opts = q.options.filter((o) => ids.includes(o.id));
    const chosen = q.allowMultiple ? opts : opts.slice(0, 1);
    if (!chosen.length) continue; // domanda saltata: l'AI userà una scelta equilibrata
    out.push({ questionId: q.id, question: q.text, optionIds: chosen.map((o) => o.id).sort(), answer: chosen.map((o) => o.label).join(", ") });
  }
  return out;
}

async function freshUser(db: D1Database, id: number): Promise<UserRow> {
  const u = await db.prepare(`SELECT * FROM users WHERE id = ?1`).bind(id).first<UserRow>();
  if (!u) throw new ApiException(500, "internal", "user vanished");
  return u;
}

searchRoutes.post("/recommend", async (c) => {
  const body = await c.req.json<RecommendRequest>().catch(() => null);
  if (!body?.searchId || typeof body.searchId !== "string") throw new ApiException(400, "bad_request", "searchId required");

  const tg = c.get("tgUser");
  const db = c.env.DB;

  // Idempotenza: se la ricerca è già completata, restituisce lo stesso risultato senza addebitare.
  const row = await db
    .prepare(`SELECT status, result_json FROM searches WHERE id = ?1 AND user_id = ?2`)
    .bind(body.searchId, tg.id)
    .first<{ status: string; result_json: string | null }>();
  if (!row) throw new ApiException(404, "not_found", "search not found");
  if (row.status === "completed" && row.result_json) {
    const prev = JSON.parse(row.result_json) as RecommendResponse;
    const credits = await getCreditsState(db, await freshUser(db, tg.id));
    return c.json({ ...prev, cached: true, credits } satisfies RecommendResponse);
  }

  const session = await loadSession(sessionsKv(c), body.searchId);
  if (!session || session.userId !== tg.id) throw new ApiException(404, "not_found", "search expired, start again");

  const user = await freshUser(db, tg.id);
  const locale = localeOf(user); // rispetta un eventuale cambio paese/lingua fatto dopo la fase 1
  const answers = resolveAnswers(session, body.answers);
  const cacheKey = `rec:${CACHE_VERSION}:${locale.lang}:${locale.country}:${locale.currency}:${await sha256Hex(
    stableStringify({ q: normalizeQuery(session.normalizedQuery), a: answers.map((a) => [a.questionId, a.optionIds]) }),
  )}`;

  // Stessa ricerca ripetuta dallo stesso utente nelle ultime 24h: non si paga due volte.
  const repeat = await db
    .prepare(`SELECT 1 AS r FROM searches WHERE user_id = ?1 AND cache_key = ?2 AND status = 'completed' AND created_at > unixepoch() - 86400 LIMIT 1`)
    .bind(user.id, cacheKey)
    .first();

  const day = utcDay();
  let source: CreditSource | null = null;
  if (!repeat) {
    source = await consumeCredit(db, user, day);
    if (!source) {
      const credits = await getCreditsState(db, user);
      return c.json({ error: "no_credits", message: "No searches left", credits }, 402);
    }
  }

  const ctx = aiCtx(c, user.id, session.searchId, "recommend");
  let core: RecommendCore | null = null;
  let cacheHit = false;
  try {
    core = await cacheGet<RecommendCore>(c.env.CACHE, cacheKey);
    if (core) {
      cacheHit = true;
      c.executionCtx.waitUntil(logCacheHit(ctx));
    } else {
      core = await runRecommend(c.env, ctx, session, answers, locale);
      c.executionCtx.waitUntil(cachePut(c.env.CACHE, cacheKey, core, ttlFor({ liveData: Boolean(core.liveData) })));
    }
  } catch (e) {
    console.error("recommend failed", e);
    if (source) await refundCredit(db, user.id, day, source);
    await db.prepare(`UPDATE searches SET status = 'failed', completed_at = unixepoch() WHERE id = ?1`).bind(session.searchId).run();
    const credits = await getCreditsState(db, await freshUser(db, user.id));
    return c.json({ error: "upstream_error", message: "Could not generate a recommendation, your credit was not used", credits }, 502);
  }

  const credits = await getCreditsState(db, await freshUser(db, user.id));
  const resp: RecommendResponse = { searchId: session.searchId, ...core, cached: cacheHit, credits };
  await db
    .prepare(
      `UPDATE searches SET status = 'completed', credit_source = ?2, cache_key = ?3, cache_hit = ?4, result_json = ?5, completed_at = unixepoch()
       WHERE id = ?1`,
    )
    .bind(session.searchId, source, cacheKey, cacheHit ? 1 : 0, JSON.stringify({ ...resp, credits: undefined }))
    .run();
  return c.json(resp);
});

/* ------------------------------------------------------------------ */

export const SHARE_PREFIX = "r_";

searchRoutes.post("/share-bonus", async (c) => {
  const body = await c.req.json<ShareBonusRequest>().catch(() => null);
  if (!body?.searchId) throw new ApiException(400, "bad_request", "searchId required");
  const tg = c.get("tgUser");
  const row = await c.env.DB.prepare(`SELECT status FROM searches WHERE id = ?1 AND user_id = ?2`)
    .bind(body.searchId, tg.id)
    .first<{ status: string }>();
  if (!row || row.status !== "completed") throw new ApiException(404, "not_found", "search not found");
  const credits = await getCreditsState(c.env.DB, await freshUser(c.env.DB, tg.id));
  const resp: ShareBonusResponse = { credits, inlineQuery: `${SHARE_PREFIX}${body.searchId}`, bonusAvailable: credits.shareBonusAvailable };
  return c.json(resp);
});
