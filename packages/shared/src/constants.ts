import type { StarsProduct } from "./api";

export const FREE_SEARCHES_PER_DAY = 3;
export const SHARE_BONUS_PER_DAY = 1;
export const MAX_QUESTIONS = 4;
export const MAX_QUERY_LENGTH = 200;

/** Durata cache risultati in KV (secondi). */
export const CACHE_TTL_MIN_SEC = 6 * 3600;
export const CACHE_TTL_MAX_SEC = 12 * 3600;

/** Catalogo Telegram Stars. Prezzi provvisori, modificabili. */
export const STARS_PRODUCTS: readonly StarsProduct[] = [
  { id: "pack_10", stars: 50, credits: 10, passDays: 0 },
  { id: "pack_50", stars: 200, credits: 50, passDays: 0 },
  { id: "pass_30d", stars: 350, credits: 0, passDays: 30 },
];
