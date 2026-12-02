/**
 * Pipeline Fase 2: annunci eBay usati + Gemini (via aiRouter) -> esattamente 1 Nuovo + 1 Usato.
 */
import type { LocaleSettings, ProductPick, RecommendResponse } from "@duopick/shared";
import type { Bindings } from "../env";
import type { SearchSession } from "../lib/session";
import { decideRoute, isBudgetExceeded, runAi, type AiCallContext } from "./aiRouter";
import { bestMatch, ebayConfigured, searchUsed, type EbayCandidate } from "./ebay";
import { newLinks, usedLinks } from "./marketplaces";
import { RECOMMEND_SCHEMA, recommendPrompt, recommendSystem, type RecommendOutput } from "./prompts";

/** La parte cacheabile della risposta (uguale per tutti gli utenti con stessa query/risposte/locale). */
export type RecommendCore = Pick<RecommendResponse, "newPick" | "usedPick" | "verdict" | "liveData" | "sources">;

export interface ResolvedAnswer {
  questionId: string;
  question: string;
  optionIds: string[];
  answer: string;
}

/** Estrae il tetto di budget dalle etichette (es. "200-400 €" -> 400, "< 150 €" -> 150). "Oltre 800" -> nessun tetto. */
export function budgetCap(answers: ResolvedAnswer[]): number | undefined {
  const b = answers.find((a) => a.questionId === "budget");
  if (!b) return undefined;
  if (/(oltre|più di|over|more than|\+|>|ab |plus de|más de|mais de)/i.test(b.answer) && !/</.test(b.answer)) return undefined;
  const nums = [...b.answer.replace(/[.\s](?=\d{3}\b)/g, "").matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
  return nums.length ? Math.max(...nums) : undefined;
}

const clampText = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const cleanList = (v: unknown, max: number, len = 90) =>
  (Array.isArray(v) ? v : []).map((x) => clampText(x, len)).filter(Boolean).slice(0, max);
function range(a: unknown, b: unknown): { min: number; max: number } {
  let min = Math.max(0, Math.round(Number(a) || 0));
  let max = Math.max(0, Math.round(Number(b) || 0));
  if (min > max) [min, max] = [max, min];
  if (!max) max = min;
  return { min, max };
}

export async function runRecommend(
  env: Bindings,
  ai: AiCallContext,
  session: SearchSession,
  answers: ResolvedAnswer[],
  locale: LocaleSettings,
): Promise<RecommendCore> {
  const today = new Date().toISOString().slice(0, 10);
  const decision = decideRoute({
    phase: "recommend",
    query: session.query,
    modelSaysComplex: session.complexity === "complex",
    modelSaysLiveData: session.needsLiveData,
    answersCount: answers.length,
    budgetExceeded: await isBudgetExceeded(env, ai.day),
  });

  const cap = budgetCap(answers);
  const ebay = await searchUsed(env, {
    query: session.normalizedQuery,
    country: locale.country,
    currency: locale.currency,
    maxPrice: cap,
  });

  const res = await runAi<RecommendOutput>(ai, decision, {
    system: recommendSystem(locale, today, decision.grounding),
    prompt: recommendPrompt({
      query: session.normalizedQuery,
      category: session.category,
      answers: answers.map((a) => ({ question: a.question, answer: a.answer })),
      ebay,
    }),
    schema: RECOMMEND_SCHEMA,
    maxOutputTokens: 1500,
    temperature: 0.2,
  });

  const out = res.data;
  if (!out?.newPick || !out?.usedPick) throw new Error("AI output missing picks");

  // ---- Usato: annuncio eBay reale se possibile ----
  const fair = range(out.usedPick.fairPriceMin, out.usedPick.fairPriceMax);
  let listing: EbayCandidate | null = ebay.find((c) => c.id === out.usedPick.ebayCandidateId) ?? null;
  const usedQuery = clampText(out.usedPick.searchQuery, 80) || clampText(out.usedPick.title, 80) || session.normalizedQuery;
  if (!listing && ebayConfigured(env)) {
    // Seconda ricerca mirata sul modello scelto dall'AI: costa zero token.
    const targeted = await searchUsed(env, { query: usedQuery, country: locale.country, currency: locale.currency, maxPrice: fair.max ? fair.max * 1.15 : undefined, limit: 20 });
    listing = bestMatch(targeted, usedQuery, fair);
  }

  const newQuery = clampText(out.newPick.searchQuery, 80) || clampText(out.newPick.title, 80) || session.normalizedQuery;
  const newPrice = range(out.newPick.priceMin, out.newPick.priceMax);
  const nLinks = newLinks(env, locale.country, locale.lang, newQuery);
  const uLinks = usedLinks(env, locale.country, usedQuery, session.category);
  const live = res.grounded && res.usage.searchQueries > 0;

  const newPick: ProductPick = {
    condition: "new",
    title: clampText(out.newPick.title, 120),
    brand: clampText(out.newPick.brand, 40) || undefined,
    model: clampText(out.newPick.model, 60) || undefined,
    price: newPrice.min ? { amount: newPrice.min, currency: locale.currency } : undefined,
    priceRange: newPrice.max ? { ...newPrice, currency: locale.currency } : undefined,
    priceIsLive: live,
    highlights: cleanList(out.newPick.highlights, 3),
    url: nLinks[0]?.url,
    source: live ? "grounding" : "ai",
    marketplaceLinks: nLinks,
  };

  const usedPick: ProductPick = {
    condition: "used",
    title: clampText(out.usedPick.title, 120),
    brand: clampText(out.usedPick.brand, 40) || undefined,
    model: clampText(out.usedPick.model, 60) || undefined,
    price: listing ? { amount: listing.price.value, currency: listing.price.currency } : fair.min ? { amount: fair.min, currency: locale.currency } : undefined,
    priceRange: fair.max ? { ...fair, currency: locale.currency } : undefined,
    priceIsLive: Boolean(listing) || live,
    highlights: cleanList(out.usedPick.highlights, 3),
    checklist: cleanList(out.usedPick.checklist, 4),
    imageUrl: listing?.imageUrl,
    url: listing?.url ?? uLinks[0]?.url,
    source: listing ? "ebay" : live ? "grounding" : "ai",
    marketplaceLinks: uLinks,
  };

  return {
    newPick,
    usedPick,
    verdict: clampText(out.verdict, 320),
    liveData: live || Boolean(listing),
    sources: res.sources.slice(0, 5).map((s) => ({ title: s.title, url: s.uri })),
  };
}
