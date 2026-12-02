/**
 * eBay Browse API (tier gratuito): annunci USATI reali per il paese dell'utente.
 * - Token applicativo (client credentials) in cache KV fino a scadenza.
 * - Risultati di ricerca in cache KV 1h (stessa query = zero chiamate).
 * - Fallimento "morbido": in caso di errore si restituisce [] e il flusso continua.
 */
import { COUNTRIES, isCountry } from "@duopick/shared";
import type { Bindings } from "../env";
import { sha256Hex } from "../lib/hash";

export interface EbayCandidate {
  id: string; // id breve per il prompt (e1, e2, ...)
  itemId: string;
  title: string;
  price: { value: number; currency: string };
  condition: string;
  url: string;
  imageUrl?: string;
  sellerFeedbackPct?: number;
}

const SCOPE = "https://api.ebay.com/oauth/api_scope";
const apiBase = (env: Pick<Bindings, "EBAY_ENV">) =>
  env.EBAY_ENV === "sandbox" ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";

export function ebayMarketplaceFor(country: string): string | null {
  return isCountry(country) ? COUNTRIES[country].ebayMarketplace : null;
}

export function ebayConfigured(env: Bindings): boolean {
  return Boolean(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET);
}

async function getToken(env: Bindings): Promise<string> {
  const cacheKey = `ebay:token:${env.EBAY_ENV ?? "production"}`;
  const cached = await env.CACHE.get(cacheKey);
  if (cached) return cached;
  const res = await fetch(`${apiBase(env)}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`)}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: SCOPE }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`eBay token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  await env.CACHE.put(cacheKey, j.access_token, { expirationTtl: Math.max(60, j.expires_in - 300) });
  return j.access_token;
}

interface RawItem {
  itemId: string;
  title: string;
  price?: { value: string; currency: string };
  condition?: string;
  conditionId?: string;
  itemWebUrl: string;
  itemAffiliateWebUrl?: string;
  image?: { imageUrl?: string };
  thumbnailImages?: { imageUrl?: string }[];
  seller?: { feedbackPercentage?: string; feedbackScore?: number };
}

export interface EbaySearchInput {
  query: string;
  country: string;
  currency: string;
  maxPrice?: number;
  limit?: number;
}

export async function searchUsed(env: Bindings, input: EbaySearchInput): Promise<EbayCandidate[]> {
  const marketplace = ebayMarketplaceFor(input.country);
  if (!marketplace || !ebayConfigured(env) || !input.query.trim()) return [];

  const limit = input.limit ?? 12;
  const cacheKey = `ebay:s:${await sha256Hex(`${marketplace}|${input.currency}|${input.query.toLowerCase()}|${input.maxPrice ?? ""}|${limit}`)}`;
  const hit = await env.CACHE.get<EbayCandidate[]>(cacheKey, "json").catch(() => null);
  if (hit) return hit;

  try {
    const token = await getToken(env);
    const filters = [
      "conditions:{USED}",
      "buyingOptions:{FIXED_PRICE|BEST_OFFER}",
      `deliveryCountry:${input.country}`,
      `priceCurrency:${input.currency}`,
    ];
    if (input.maxPrice && input.maxPrice > 0) filters.push(`price:[..${Math.round(input.maxPrice)}]`);
    const url = new URL(`${apiBase(env)}/buy/browse/v1/item_summary/search`);
    url.searchParams.set("q", input.query.slice(0, 100));
    url.searchParams.set("filter", filters.join(","));
    url.searchParams.set("limit", String(Math.min(limit * 2, 50))); // ne prendiamo di più e filtriamo

    const ctxParts = [`contextualLocation=${encodeURIComponent(`country=${input.country}`)}`];
    if (env.EBAY_CAMPAIGN_ID) ctxParts.unshift(`affiliateCampaignId=${env.EBAY_CAMPAIGN_ID}`);

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-EBAY-C-MARKETPLACE-ID": marketplace,
        "X-EBAY-C-ENDUSERCTX": ctxParts.join(","),
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`eBay search ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { itemSummaries?: RawItem[] };
    const out = toCandidates(j.itemSummaries ?? [], limit);
    await env.CACHE.put(cacheKey, JSON.stringify(out), { expirationTtl: 3600 });
    return out;
  } catch (e) {
    console.warn("eBay search failed", (e as Error).message);
    return [];
  }
}

/** Filtra annunci poco affidabili e normalizza. Esportata per i test. */
export function toCandidates(items: RawItem[], limit: number): EbayCandidate[] {
  return items
    .filter((it) => it.price && Number(it.price.value) > 0)
    .filter((it) => {
      const pct = it.seller?.feedbackPercentage ? Number(it.seller.feedbackPercentage) : null;
      return pct == null || pct >= 95;
    })
    // esclude ricambi/non funzionanti (conditionId 7000 = "For parts or not working")
    .filter((it) => it.conditionId !== "7000")
    .slice(0, limit)
    .map((it, i) => ({
      id: `e${i + 1}`,
      itemId: it.itemId,
      title: it.title,
      price: { value: Number(it.price!.value), currency: it.price!.currency },
      condition: it.condition ?? "Used",
      url: it.itemAffiliateWebUrl ?? it.itemWebUrl,
      imageUrl: it.image?.imageUrl ?? it.thumbnailImages?.[0]?.imageUrl,
      sellerFeedbackPct: it.seller?.feedbackPercentage ? Number(it.seller.feedbackPercentage) : undefined,
    }));
}

/**
 * Sceglie l'annuncio migliore per un modello già deciso dall'AI (nessuna chiamata AI):
 * titolo che contiene i token del modello, prezzo nel range equo (tolleranza 15%), il più economico.
 */
export function bestMatch(cands: EbayCandidate[], modelQuery: string, fair: { min: number; max: number }): EbayCandidate | null {
  const tokens = modelQuery.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
  const lo = fair.min * 0.6; // troppo economico = sospetto
  const hi = fair.max * 1.15;
  const ok = cands.filter((c) => {
    const t = c.title.toLowerCase();
    return tokens.every((tok) => t.includes(tok)) && c.price.value >= lo && c.price.value <= hi;
  });
  return ok.sort((a, b) => a.price.value - b.price.value)[0] ?? null;
}
