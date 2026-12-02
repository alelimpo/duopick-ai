import type { Country, Currency, Lang, LocaleSettings } from "./locale";

/* ------------------------------------------------------------------ */
/* Contratti API condivisi tra apps/api (Hono) e apps/web (React).     */
/* Tutti gli endpoint richiedono `Authorization: tma <initData>`.       */
/* ------------------------------------------------------------------ */

export interface ApiError {
  error: string; // codice macchina, es. "unauthorized", "no_credits"
  message?: string;
}

/** Stato crediti mostrato nell'header dell'app. */
export interface CreditsState {
  freeRemainingToday: number; // 0..FREE_SEARCHES_PER_DAY + bonus
  shareBonusAvailable: boolean; // può ancora guadagnare +1 condividendo oggi
  paidCredits: number;
  passExpiresAt: string | null; // ISO; pass = ricerche illimitate
}

/** GET /me */
export interface MeResponse {
  user: { id: number; firstName: string; username?: string };
  locale: LocaleSettings;
  credits: CreditsState;
}

/** PATCH /me/locale */
export interface UpdateLocaleRequest {
  lang?: Lang;
  country?: Country;
}

/* ---------- Fase 1: domande adattive ---------- */

export interface QuestionOption {
  id: string;
  label: string;
}

export interface Question {
  id: string;
  text: string;
  options: QuestionOption[]; // 2..5 opzioni cliccabili
  allowMultiple?: boolean;
}

/** POST /analyze-query */
export interface AnalyzeQueryRequest {
  query: string;
}

export interface AnalyzeQueryResponse {
  searchId: string;
  normalizedQuery: string;
  questions: Question[]; // 0..4 (MAX_QUESTIONS)
}

/* ---------- Fase 2: 1 Nuovo + 1 Usato ---------- */

/** POST /recommend */
export interface RecommendRequest {
  searchId: string;
  answers: Record<string, string[]>; // questionId -> optionId[]
}

export interface Price {
  amount: number;
  currency: Currency | string;
}

export interface MarketplaceLink {
  name: string; // "Subito", "Vinted", "Wallapop", "eBay", ...
  url: string;
}

export interface ProductPick {
  condition: "new" | "used";
  title: string;
  brand?: string;
  model?: string;
  imageUrl?: string;
  price?: Price; // prezzo stimato o reale (eBay)
  priceIsLive: boolean; // true se da eBay API o Search Grounding
  highlights: string[]; // max 3 punti chiave
  url?: string; // link principale (eventualmente affiliato)
  source: "ebay" | "ai" | "grounding";
  marketplaceLinks: MarketplaceLink[]; // ricerche pre-filtrate su marketplace locali
}

export interface RecommendResponse {
  searchId: string;
  newPick: ProductPick;
  usedPick: ProductPick;
  verdict: string; // breve verdetto comparativo AI
  cached: boolean;
  credits: CreditsState;
}

/* ---------- Condivisione / bonus ---------- */

/** POST /share-bonus — chiamato dopo switchInlineQuery riuscito */
export interface ShareBonusRequest {
  searchId: string;
}

/* ---------- Pagamenti Telegram Stars ---------- */

export type ProductId = "pack_10" | "pack_50" | "pass_30d";

export interface StarsProduct {
  id: ProductId;
  stars: number; // prezzo in XTR
  credits: number; // crediti aggiunti (0 per i pass)
  passDays: number; // giorni di pass illimitato (0 per i pacchetti)
}

/** POST /payments/invoice */
export interface CreateInvoiceRequest {
  productId: ProductId;
}

export interface CreateInvoiceResponse {
  invoiceLink: string; // da aprire con WebApp.openInvoice()
}
