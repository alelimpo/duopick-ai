/**
 * POST /webhook — update dal bot Telegram (setWebhook con secret_token).
 * Gestisce: pagamenti Stars (pre_checkout_query, successful_payment), condivisione inline
 * (inline_query "r_<searchId>", chosen_inline_result -> bonus +1), comandi /start /paysupport /terms /support.
 * Risponde sempre 200 rapidamente: Telegram ritenta gli update con risposta diversa da 2xx.
 */
import type { RecommendResponse, TelegramUser } from "@duopick/shared";
import { Hono } from "hono";
import type { AppEnv, Bindings } from "../env";
import { upsertTelegramUser, utcDay } from "../lib/users";
import { grantShareBonus } from "../services/credits";
import { findProduct, parsePayload } from "../services/products";
import { miniAppLink, tg } from "../services/telegram";
import { SHARE_PREFIX } from "./search";

interface Update {
  update_id: number;
  message?: {
    message_id: number;
    from?: TelegramUser;
    chat: { id: number; type: string };
    text?: string;
    successful_payment?: {
      currency: string;
      total_amount: number;
      invoice_payload: string;
      telegram_payment_charge_id: string;
      provider_payment_charge_id?: string;
    };
    refunded_payment?: { telegram_payment_charge_id: string };
  };
  pre_checkout_query?: { id: string; from: TelegramUser; currency: string; total_amount: number; invoice_payload: string };
  inline_query?: { id: string; from: TelegramUser; query: string };
  chosen_inline_result?: { result_id: string; from: TelegramUser; query: string };
}

export const webhookRoutes = new Hono<AppEnv>();

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

webhookRoutes.post("/webhook", async (c) => {
  const secret = c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "";
  if (!c.env.TELEGRAM_WEBHOOK_SECRET || !timingSafeEqual(secret, c.env.TELEGRAM_WEBHOOK_SECRET)) {
    return c.json({ ok: false }, 401);
  }
  const update = await c.req.json<Update>().catch(() => null);
  if (!update) return c.json({ ok: true });
  try {
    await handleUpdate(c.env, update);
  } catch (e) {
    // I pagamenti non devono mai andare persi: per successful_payment rispondiamo 500 così Telegram ritenta
    // (l'inserimento è idempotente su telegram_payment_charge_id). Il resto viene solo loggato.
    console.error("webhook update failed", update.update_id, e);
    if (update.message?.successful_payment) return c.json({ ok: false }, 500);
  }
  return c.json({ ok: true });
});

export async function handleUpdate(env: Bindings, u: Update): Promise<void> {
  if (u.pre_checkout_query) return onPreCheckout(env, u.pre_checkout_query);
  if (u.message?.successful_payment && u.message.from) return onPaid(env, u.message.from, u.message.successful_payment);
  if (u.message?.refunded_payment) return onRefunded(env, u.message.refunded_payment.telegram_payment_charge_id);
  if (u.inline_query) return onInlineQuery(env, u.inline_query);
  if (u.chosen_inline_result) return onChosenInline(env, u.chosen_inline_result);
  if (u.message?.text && u.message.from) return onCommand(env, u.message.chat.id, u.message.from, u.message.text);
}

/* ---------------- Pagamenti ---------------- */

async function onPreCheckout(env: Bindings, q: NonNullable<Update["pre_checkout_query"]>): Promise<void> {
  const p = parsePayload(q.invoice_payload);
  const product = p ? findProduct(p.productId) : undefined;
  const ok = Boolean(p && product && p.userId === q.from.id && q.currency === "XTR" && q.total_amount === product.stars);
  await tg(env.BOT_TOKEN, "answerPreCheckoutQuery", ok
    ? { pre_checkout_query_id: q.id, ok: true }
    : { pre_checkout_query_id: q.id, ok: false, error_message: "This offer is no longer valid. Please try again from the app." });
}

export async function onPaid(env: Bindings, from: TelegramUser, sp: NonNullable<NonNullable<Update["message"]>["successful_payment"]>): Promise<void> {
  const p = parsePayload(sp.invoice_payload);
  const product = p ? findProduct(p.productId) : undefined;
  if (!p || !product || sp.currency !== "XTR") {
    console.error("successful_payment with unknown payload", sp.invoice_payload, sp.telegram_payment_charge_id);
    return; // pagamento registrato da Telegram: gestibile a mano via /paysupport + refundStarPayment
  }
  const user = await upsertTelegramUser(env.DB, from);
  const db = env.DB;

  // Idempotenza: telegram_payment_charge_id è UNIQUE, un retry del webhook non accredita due volte.
  const ins = await db
    .prepare(
      `INSERT INTO payments (user_id, product_id, invoice_payload, stars_amount, credits_granted, pass_days, telegram_payment_charge_id, provider_payment_charge_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(telegram_payment_charge_id) DO NOTHING
       RETURNING id`,
    )
    .bind(user.id, product.id, sp.invoice_payload, sp.total_amount, product.credits, product.passDays, sp.telegram_payment_charge_id, sp.provider_payment_charge_id ?? null)
    .first<{ id: number }>();
  if (!ins) return;

  if (product.credits > 0) {
    await db.prepare(`UPDATE users SET paid_credits = paid_credits + ?2, updated_at = unixepoch() WHERE id = ?1`).bind(user.id, product.credits).run();
  }
  if (product.passDays > 0) {
    // Estende un pass già attivo invece di sovrascriverlo.
    await db
      .prepare(
        `UPDATE users SET pass_expires_at = MAX(COALESCE(pass_expires_at, 0), unixepoch()) + ?2 * 86400, updated_at = unixepoch() WHERE id = ?1`,
      )
      .bind(user.id, product.passDays)
      .run();
  }

  const msg = user.lang === "it"
    ? `✅ Pagamento ricevuto, grazie! ${product.credits ? `+${product.credits} ricerche aggiunte.` : `Pass attivo per ${product.passDays} giorni.`}`
    : `✅ Payment received, thank you! ${product.credits ? `+${product.credits} searches added.` : `Pass active for ${product.passDays} days.`}`;
  await tg(env.BOT_TOKEN, "sendMessage", { chat_id: user.id, text: msg }).catch((e) => console.warn(e));
}

/** Rimborso (es. eseguito con refundStarPayment): revoca quanto concesso, senza andare sotto zero. */
async function onRefunded(env: Bindings, chargeId: string): Promise<void> {
  const pay = await env.DB.prepare(
    `UPDATE payments SET status = 'refunded', refunded_at = unixepoch() WHERE telegram_payment_charge_id = ?1 AND status = 'paid'
     RETURNING user_id, credits_granted, pass_days`,
  )
    .bind(chargeId)
    .first<{ user_id: number; credits_granted: number; pass_days: number }>();
  if (!pay) return;
  await env.DB.prepare(
    `UPDATE users SET paid_credits = MAX(0, paid_credits - ?2),
       pass_expires_at = CASE WHEN ?3 > 0 AND pass_expires_at IS NOT NULL THEN pass_expires_at - ?3 * 86400 ELSE pass_expires_at END,
       updated_at = unixepoch() WHERE id = ?1`,
  )
    .bind(pay.user_id, pay.credits_granted, pay.pass_days)
    .run();
}

/* ---------------- Condivisione inline ---------------- */

const SEARCH_ID_RE = /^[0-9a-f-]{36}$/i;

function shareText(r: RecommendResponse, lang: string): string {
  const fmt = (p?: { amount: number; currency: string }) =>
    p ? new Intl.NumberFormat(lang, { style: "currency", currency: p.currency, maximumFractionDigits: 0 }).format(p.amount) : "";
  const it = lang === "it";
  return [
    `🆕 ${it ? "Nuovo" : "New"}: ${r.newPick.title}${r.newPick.price ? ` · ${fmt(r.newPick.price)}` : ""}`,
    `♻️ ${it ? "Usato" : "Used"}: ${r.usedPick.title}${r.usedPick.price ? ` · ${fmt(r.usedPick.price)}` : ""}`,
    "",
    `🤖 ${r.verdict}`,
  ].join("\n");
}

async function onInlineQuery(env: Bindings, q: NonNullable<Update["inline_query"]>): Promise<void> {
  const id = q.query.startsWith(SHARE_PREFIX) ? q.query.slice(SHARE_PREFIX.length).trim() : "";
  let results: unknown[] = [];
  if (SEARCH_ID_RE.test(id)) {
    const row = await env.DB.prepare(`SELECT s.result_json, u.lang FROM searches s JOIN users u ON u.id = s.user_id WHERE s.id = ?1 AND s.status = 'completed'`)
      .bind(id)
      .first<{ result_json: string; lang: string }>();
    if (row?.result_json) {
      const r = JSON.parse(row.result_json) as RecommendResponse;
      const link = miniAppLink(env.BOT_USERNAME, env.MINI_APP_SHORT_NAME, `s_${id.replace(/-/g, "")}`);
      results = [
        {
          type: "article",
          id: `r_${id}`, // max 64 byte; usato in chosen_inline_result
          title: `DuoPick: ${r.newPick.title} vs ${r.usedPick.title}`.slice(0, 100),
          description: r.verdict.slice(0, 120),
          thumbnail_url: r.usedPick.imageUrl,
          input_message_content: { message_text: shareText(r, row.lang) },
          reply_markup: link
            ? { inline_keyboard: [[{ text: row.lang === "it" ? "Trova il tuo DuoPick" : "Find your DuoPick", url: link }]] }
            : undefined,
        },
      ];
    }
  }
  await tg(env.BOT_TOKEN, "answerInlineQuery", { inline_query_id: q.id, results, cache_time: 0, is_personal: true });
}

/** Richiede l'inline feedback attivo su BotFather (/setinlinefeedback = 100%). */
async function onChosenInline(env: Bindings, r: NonNullable<Update["chosen_inline_result"]>): Promise<void> {
  if (!r.result_id.startsWith("r_")) return;
  const searchId = r.result_id.slice(2);
  if (!SEARCH_ID_RE.test(searchId)) return;
  const granted = await grantShareBonus(env.DB, r.from.id, searchId, utcDay());
  if (granted) {
    const it = (r.from.language_code ?? "").startsWith("it");
    await tg(env.BOT_TOKEN, "sendMessage", {
      chat_id: r.from.id,
      text: it ? "🎁 Grazie per aver condiviso! +1 ricerca gratuita per oggi." : "🎁 Thanks for sharing! +1 free search for today.",
    }).catch(() => undefined);
  }
}

/* ---------------- Comandi ---------------- */

const TEXTS = {
  it: {
    start: "Ciao! Dimmi cosa vuoi comprare: ti trovo il miglior prodotto NUOVO e il miglior USATO, con un verdetto chiaro. 3 ricerche gratis al giorno.",
    open: "Apri DuoPick",
    paysupport: "Problemi con un pagamento? Rispondi a questo messaggio con data, importo in Stars e cosa è successo: ti rispondiamo entro 48 ore. Nota: il supporto di Telegram non può aiutarti con gli acquisti fatti in questo bot.",
    terms: "Termini di DuoPick AI: i consigli sono generati da un'AI e possono contenere errori; verifica prezzo e condizioni prima di acquistare. Alcuni link sono di affiliazione: possiamo ricevere una commissione senza costi per te. Le ricerche acquistate con Telegram Stars non scadono; il pass dura il numero di giorni indicato (uso corretto fino a 50 ricerche al giorno). Rimborsi via /paysupport.",
    support: "Per assistenza scrivi qui la tua domanda. Per i pagamenti usa /paysupport.",
  },
  en: {
    start: "Hi! Tell me what you want to buy: I'll find the best NEW product and the best USED one, with a clear verdict. 3 free searches a day.",
    open: "Open DuoPick",
    paysupport: "Problem with a payment? Reply to this message with the date, the amount in Stars and what happened: we'll answer within 48 hours. Note: Telegram support cannot help with purchases made in this bot.",
    terms: "DuoPick AI terms: recommendations are AI-generated and may contain mistakes; check price and condition before buying. Some links are affiliate links: we may earn a commission at no cost to you. Searches bought with Telegram Stars never expire; a pass lasts the stated number of days (fair use up to 50 searches per day). Refunds via /paysupport.",
    support: "For help, write your question here. For payments use /paysupport.",
  },
};

async function onCommand(env: Bindings, chatId: number, from: TelegramUser, text: string): Promise<void> {
  const cmd = text.split(/[\s@]/)[0]?.toLowerCase();
  const t = (from.language_code ?? "").startsWith("it") ? TEXTS.it : TEXTS.en;
  const link = miniAppLink(env.BOT_USERNAME, env.MINI_APP_SHORT_NAME);
  switch (cmd) {
    case "/start":
      await tg(env.BOT_TOKEN, "sendMessage", {
        chat_id: chatId,
        text: t.start,
        reply_markup: env.WEB_ORIGIN
          ? { inline_keyboard: [[{ text: t.open, web_app: { url: env.WEB_ORIGIN } }]] }
          : link
            ? { inline_keyboard: [[{ text: t.open, url: link }]] }
            : undefined,
      });
      return;
    case "/paysupport":
      await tg(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: t.paysupport });
      return;
    case "/terms":
      await tg(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: t.terms });
      return;
    case "/support":
    case "/help":
      await tg(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: t.support });
      return;
  }
}
