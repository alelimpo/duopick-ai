import type { TelegramUser } from "@duopick/shared";

/** Binding del Worker (wrangler.toml + secret). */
export interface Bindings {
  DB: D1Database;
  CACHE: KVNamespace;
  SESSIONS: KVNamespace;

  // vars
  WEB_ORIGIN: string;
  INIT_DATA_MAX_AGE_SEC: string;
  ENVIRONMENT: string;
  GEMINI_MODEL_LITE: string;
  GEMINI_MODEL_FLASH: string;

  // secrets
  BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  GEMINI_API_KEY: string;
  EBAY_CLIENT_ID: string;
  EBAY_CLIENT_SECRET: string;
  EBAY_CAMPAIGN_ID?: string;
  // vars opzionali usate da aiRouter / marketplace / webhook (thread Backend)
  /** Catena di fallback Gemini separata da virgole, provata dopo i modelli principali. */
  GEMINI_MODEL_FALLBACKS?: string;
  /** JSON {"<model>":{"in":0.1,"out":0.4}} USD per 1M token: override del listino interno. */
  GEMINI_PRICING?: string;
  /** Tetto spesa AI giornaliero in USD: superato, si forza Flash-Lite senza grounding. */
  AI_DAILY_BUDGET_USD?: string;
  /** JSON {"IT":"mytag-21","DE":"mytag-21"} per i link Amazon affiliati. */
  AMAZON_TAGS?: string;
  /** Username del bot senza @ (bottone "Apri DuoPick" nei messaggi condivisi). */
  BOT_USERNAME?: string;
  /** Short name della Mini App su BotFather (link t.me/<bot>/<app>). */
  MINI_APP_SHORT_NAME?: string;
  /** "sandbox" per usare api.sandbox.ebay.com. */
  EBAY_ENV?: string;
  /** Solo sviluppo locale: "1" accetta initData non firmato. Ignorato se ENVIRONMENT=production. */
  DEV_BYPASS_AUTH?: string;
}

/** Variabili per-request impostate dai middleware. */
export interface Variables {
  tgUser: TelegramUser;
  /** initData già validato, parsato (query_id, auth_date, start_param, ...). */
  initData: URLSearchParams;
}

export type AppEnv = { Bindings: Bindings; Variables: Variables };
