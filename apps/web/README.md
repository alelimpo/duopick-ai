# @duopick/web — Telegram Mini App

React 19 + Vite + Tailwind v4 + `@twa-dev/sdk`. Tipi e costanti da `@duopick/shared`.

## Sviluppo

```bash
pnpm --filter @duopick/web dev          # http://localhost:5173, usa i mock se VITE_API_URL è vuoto
VITE_API_URL=http://localhost:8787 pnpm --filter @duopick/web dev   # contro il Worker locale (DEV_BYPASS_AUTH=1)
pnpm --filter @duopick/web test         # vitest
pnpm --filter @duopick/web build        # -> apps/web/dist (Cloudflare Pages)
```

Variabili (`.env.example`): `VITE_API_URL`, `VITE_USE_MOCKS`, `VITE_BOT_USERNAME`.

## Flusso

0. Primo avvio: intro di 3 schermate con "Salta" (`screens/OnboardingScreen.tsx`), ricordata in localStorage e Telegram CloudStorage.
1. Avvio: `initTelegram()` (ready, expand, colori header). Locale provvisorio da localStorage o `language_code`; poi `GET /me` restituisce locale definitivo e crediti.
2. Ricerca → `POST /analyze-query` → 0-4 domande (una per schermata; scelta singola avanza da sola, multipla con MainButton "Avanti"; "Salta" invia `[]`).
3. `POST /recommend` → esattamente due card (Nuovo, Usato) + verdetto AI + link marketplace locali.
4. Header: chip crediti (apre saldo + pacchetti Stars) e chip lingua/paese/valuta (`PATCH /me/locale`; la valuta segue il paese).
5. Errore `no_credits` / HTTP 402 → sheet paywall.

## Integrazioni Telegram

- Tema: le variabili `--tg-theme-*` sono mappate sui colori Tailwind (`bg`, `bg2`, `section`, `text`, `hint`, `button`, ...) in `src/index.css`. Fuori da Telegram c'è un fallback chiaro/scuro.
- MainButton e BackButton nativi dentro Telegram; fuori, bottoni HTML equivalenti (`components/NativeButtons.tsx`).
- Condivisione: `POST /share-bonus {searchId}` e poi `switchInlineQuery("r_<searchId>", ["users","groups","channels"])`. La chiamata al bonus avviene prima perché aprire il selettore chat può chiudere la Mini App; il bot deve gestire le inline query `r_<searchId>`.
- Stars: `POST /payments/invoice {productId}` → `WebApp.openInvoice(link)`; se `paid`, rilegge `/me` dopo ~1,2 s (l'accredito lo fa il webhook `successful_payment`).

## Struttura

```
src/
  App.tsx                 macchina a stati delle schermate
  lib/api.ts              client (Authorization: tma <initData>) + switch mock
  lib/mock.ts             mock in memoria con lo stesso contratto
  lib/telegram.ts         wrapper @twa-dev/sdk (haptics, link, invoice, share)
  lib/locale.ts           bandiere, formattazione prezzi, locale iniziale
  i18n/                   dizionari it/en/es/fr/de/pt
  screens/                Search, Questions, Loading, Result
  components/             Header, PickCard, Sheet, SettingsSheet, CreditsSheet, NativeButtons
```
