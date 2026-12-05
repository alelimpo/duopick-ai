# DuoPick AI

Telegram Mini App che per ogni ricerca restituisce **esattamente due risultati**: il miglior prodotto **Nuovo** e il miglior **Usato**, con un verdetto AI.

## Struttura

```
apps/api         Cloudflare Worker (Hono, TypeScript) — D1 + KV
  migrations/    schema D1 (0001_init.sql = schema iniziale)
  src/middleware/auth.ts   validazione Telegram initData (HMAC-SHA256)
apps/web         Telegram Mini App (React + Vite) → Cloudflare Pages
packages/shared  tipi e costanti condivisi (contratti API, lingue/paesi/valute, prodotti Stars)
.github/workflows  ci.yml (PR + main), deploy.yml (main → Workers + Pages)
```

## Sviluppo locale

```bash
corepack enable && pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # metti BOT_TOKEN ecc.
pnpm db:migrate:local
pnpm dev:api        # http://localhost:8787
pnpm dev:web        # http://localhost:5173
pnpm typecheck && pnpm test
```

Con `DEV_BYPASS_AUTH=1` (solo se `ENVIRONMENT` ≠ `production`) il Worker accetta initData non firmato, per provare l'app fuori da Telegram.

## Autenticazione

Il frontend invia `Authorization: tma <Telegram.WebApp.initData>`. Il middleware `requireTelegramAuth` verifica l'HMAC con `BOT_TOKEN`, rifiuta initData più vecchi di `INIT_DATA_MAX_AGE_SEC` (24h) e mette l'utente in `c.get("tgUser")`. Lingua dedotta da `language_code`, paese da `request.cf.country` (initData non contiene il paese); l'utente può cambiarli con `PATCH /me/locale`.

## Setup Cloudflare (una tantum, tutto da GitHub)

1. Su Cloudflare crea un API token custom con permessi **Account**: Workers Scripts, Workers KV Storage, D1, Cloudflare Pages → *Edit*.
2. Su GitHub (Settings → Secrets and variables → Actions) aggiungi i secret:
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`,
   `GEMINI_API_KEY`, `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` (opz. `EBAY_CAMPAIGN_ID`).
3. Esegui il workflow **Bootstrap Cloudflare** (Actions → Run workflow): crea D1 e KV se mancano e stampa gli ID. Copiali in `apps/api/wrangler.toml` (lo script è anche eseguibile in locale: `scripts/cf-bootstrap.sh`).
4. Il workflow **Deploy** (push su `main` o manuale) poi fa tutto da solo:
   - crea il progetto Pages `duopick` se manca e passa il suo URL al Worker come `WEB_ORIGIN` (CORS);
   - applica le migration D1, deploya il Worker e copia nel Worker i secret valorizzati;
   - registra il webhook Telegram (`/webhook`, con `secret_token` e `allowed_updates` message, pre_checkout_query, inline_query, chosen_inline_result);
   - builda il frontend con l'URL del Worker, lo pubblica su Pages e imposta il menu button del bot sulla Mini App.

### Bot Telegram (manuale, su @BotFather)

- `/newbot` per creare il bot e ottenere `BOT_TOKEN`.
- `/setinline` e `/setinlinefeedback` al 100%: il bonus condivisione `+1` viene accreditato su `chosen_inline_result`.
- (Opzionale) `/newapp` con l'URL Pages per avere il link diretto `t.me/<bot>/<app>`; poi imposta `MINI_APP_SHORT_NAME` in `wrangler.toml`.

Ogni push su `main` esegue CI, applica le migration D1, deploya il Worker e poi il frontend su Pages.
