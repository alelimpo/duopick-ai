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

## Setup Cloudflare (una tantum)

```bash
cd apps/api
pnpm exec wrangler login
pnpm exec wrangler d1 create duopick-db            # copia database_id in wrangler.toml
pnpm exec wrangler kv namespace create CACHE       # copia id in wrangler.toml
pnpm exec wrangler kv namespace create SESSIONS    # copia id in wrangler.toml
for s in BOT_TOKEN TELEGRAM_WEBHOOK_SECRET GEMINI_API_KEY EBAY_CLIENT_ID EBAY_CLIENT_SECRET; do
  pnpm exec wrangler secret put $s
done
```

Su GitHub (Settings → Secrets and variables → Actions):
- Secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts, D1, Workers KV, Pages: Edit), `CLOUDFLARE_ACCOUNT_ID`
- Variables: `API_URL` = URL del Worker (es. `https://duopick-api.<subdomain>.workers.dev`)

### Bot Telegram

1. Su @BotFather: crea la Mini App (`/newapp`) puntando all'URL Pages, poi attiva `/setinline` e `/setinlinefeedback` al 100%: il bonus condivisione `+1` viene accreditato su `chosen_inline_result`.
2. Registra il webhook con lo stesso `TELEGRAM_WEBHOOK_SECRET` impostato nel Worker:

```bash
curl -s "https://api.telegram.org/bot$BOT_TOKEN/setWebhook" \
  -H 'content-type: application/json' \
  -d '{"url":"https://duopick-api.<subdomain>.workers.dev/webhook",
       "secret_token":"'"$TELEGRAM_WEBHOOK_SECRET"'",
       "allowed_updates":["message","pre_checkout_query","inline_query","chosen_inline_result"]}'
```

Dopo il primo deploy aggiorna `WEB_ORIGIN` in `wrangler.toml` con l'URL Pages reale e imposta la Mini App URL in @BotFather.

Ogni push su `main` esegue CI, applica le migration D1, deploya il Worker e poi il frontend su Pages.
