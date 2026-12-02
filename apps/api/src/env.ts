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
