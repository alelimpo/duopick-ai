-- DuoPick AI — schema iniziale Cloudflare D1 (SQLite)
-- Convenzioni: timestamp in secondi Unix (INTEGER), giorni come 'YYYY-MM-DD' in UTC,
-- importi Stars come INTEGER, costi AI in micro-dollari (USD * 1e6) per evitare float.

-- Utenti Telegram ---------------------------------------------------------
CREATE TABLE users (
  id               INTEGER PRIMARY KEY,           -- Telegram user id
  username         TEXT,
  first_name       TEXT NOT NULL DEFAULT '',
  language_code    TEXT,                          -- grezzo da Telegram
  lang             TEXT NOT NULL DEFAULT 'en',    -- lingua UI scelta/dedotta
  country          TEXT NOT NULL DEFAULT 'US',    -- ISO 3166-1 alpha-2
  currency         TEXT NOT NULL DEFAULT 'USD',   -- ISO 4217
  is_premium       INTEGER NOT NULL DEFAULT 0,
  paid_credits     INTEGER NOT NULL DEFAULT 0 CHECK (paid_credits >= 0),
  pass_expires_at  INTEGER,                       -- pass illimitato attivo fino a
  is_banned        INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  last_seen_at     INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Crediti gratuiti giornalieri (una riga per utente per giorno UTC) ------
CREATE TABLE daily_usage (
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day              TEXT NOT NULL,                 -- 'YYYY-MM-DD' UTC
  free_used        INTEGER NOT NULL DEFAULT 0,    -- ricerche gratuite consumate
  bonus_earned     INTEGER NOT NULL DEFAULT 0,    -- +1 da condivisione (max SHARE_BONUS_PER_DAY)
  paid_used        INTEGER NOT NULL DEFAULT 0,    -- crediti a pagamento consumati oggi (statistica)
  PRIMARY KEY (user_id, day)
);

-- Ricerche (una per /analyze-query; aggiornata da /recommend) -------------
CREATE TABLE searches (
  id               TEXT PRIMARY KEY,              -- uuid
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query            TEXT NOT NULL,
  normalized_query TEXT,
  lang             TEXT NOT NULL,
  country          TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'questions'
                   CHECK (status IN ('questions', 'completed', 'failed')),
  credit_source    TEXT CHECK (credit_source IN ('free', 'bonus', 'paid', 'pass')),
  cache_key        TEXT,
  cache_hit        INTEGER NOT NULL DEFAULT 0,
  result_json      TEXT,                          -- RecommendResponse serializzata (per condivisione)
  created_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  completed_at     INTEGER
);
CREATE INDEX idx_searches_user_created ON searches(user_id, created_at DESC);

-- Condivisioni (bonus +1 al giorno) --------------------------------------
CREATE TABLE shares (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  search_id        TEXT NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
  day              TEXT NOT NULL,
  bonus_granted    INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (user_id, search_id)
);

-- Pagamenti Telegram Stars (XTR) -----------------------------------------
CREATE TABLE payments (
  id                          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id                     INTEGER NOT NULL REFERENCES users(id),
  product_id                  TEXT NOT NULL,      -- 'pack_10' | 'pack_50' | 'pass_30d'
  invoice_payload             TEXT NOT NULL,
  currency                    TEXT NOT NULL DEFAULT 'XTR',
  stars_amount                INTEGER NOT NULL CHECK (stars_amount > 0),
  credits_granted             INTEGER NOT NULL DEFAULT 0,
  pass_days                   INTEGER NOT NULL DEFAULT 0,
  telegram_payment_charge_id  TEXT NOT NULL UNIQUE, -- idempotenza del webhook
  provider_payment_charge_id  TEXT,
  status                      TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'refunded')),
  created_at                  INTEGER NOT NULL DEFAULT (unixepoch()),
  refunded_at                 INTEGER
);
CREATE INDEX idx_payments_user ON payments(user_id, created_at DESC);

-- Log costi AI (una riga per chiamata al modello) ------------------------
CREATE TABLE ai_cost_log (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  search_id        TEXT REFERENCES searches(id) ON DELETE SET NULL,
  phase            TEXT NOT NULL CHECK (phase IN ('analyze', 'recommend', 'other')),
  provider         TEXT NOT NULL DEFAULT 'gemini',
  model            TEXT NOT NULL,                 -- es. 'gemini-flash-lite', 'gemini-flash'
  complexity       TEXT,                          -- 'simple' | 'complex' (decisione aiRouter)
  grounding_used   INTEGER NOT NULL DEFAULT 0,
  fallback_used    INTEGER NOT NULL DEFAULT 0,    -- 1 se rate limit → modello di riserva
  cache_hit        INTEGER NOT NULL DEFAULT 0,
  input_tokens     INTEGER NOT NULL DEFAULT 0,
  output_tokens    INTEGER NOT NULL DEFAULT 0,
  cost_usd_micros  INTEGER NOT NULL DEFAULT 0,
  latency_ms       INTEGER,
  error            TEXT,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_ai_cost_created ON ai_cost_log(created_at);
CREATE INDEX idx_ai_cost_search ON ai_cost_log(search_id);

-- Click su link affiliati (opzionale, per misurare le conversioni) -------
CREATE TABLE affiliate_clicks (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  search_id        TEXT REFERENCES searches(id) ON DELETE SET NULL,
  merchant         TEXT NOT NULL,
  url              TEXT NOT NULL,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch())
);
