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
  category?: string; // es. "smartphone", "aspirapolvere"
  credits?: CreditsState; // stato crediti (per mostrare il paywall prima delle domande)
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
  affiliate?: boolean; // true se il link contiene un tag di affiliazione (obbligo di disclosure in UI)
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
  /** Range di prezzo stimato/equo (nuovo: street price; usato: prezzo giusto da pagare). */
  priceRange?: { min: number; max: number; currency: Currency | string };
  /** Solo usato: 2-4 cose da controllare prima di comprare. */
  checklist?: string[];
}

export interface RecommendResponse {
  searchId: string;
  newPick: ProductPick;
  usedPick: ProductPick;
  verdict: string; // breve verdetto comparativo AI
  cached: boolean;
  liveData?: boolean; // true se usato Google Search Grounding (prezzi live)
  sources?: { title?: string; url: string }[]; // fonti web del grounding (da mostrare se presenti)
  credits: CreditsState;
}

/* ---------- Condivisione / bonus ---------- */

/** POST /share-bonus — chiamato dopo switchInlineQuery riuscito */
export interface ShareBonusRequest {
  searchId: string;
}

/**
 * Risposta di POST /share-bonus. Il frontend chiama poi
 * WebApp.switchInlineQuery(inlineQuery, ["users","groups","channels"]) — inlineQuery = "r_<searchId>".
 * Il +1 viene accreditato lato server quando Telegram conferma l'invio
 * (update chosen_inline_result), quindi non è falsificabile dal client:
 * il frontend aggiorna i crediti con GET /me al ritorno in app.
 */
export interface ShareBonusResponse {
  credits: CreditsState;
  inlineQuery: string; // "r_<searchId>"
  bonusAvailable: boolean;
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
