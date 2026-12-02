import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/index";
import { signInitData } from "../src/lib/telegram-init-data";
import { fakeCtx, fakeD1, fakeKV } from "./fakes";

const BOT = "123:TEST";
const USER = { id: 42, first_name: "Ale", language_code: "it" };

async function initData(user = USER) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user), query_id: "q" });
  p.set("hash", await signInitData(p, BOT));
  return p.toString();
}

let env: Record<string, unknown>;
let tgCalls: { method: string; body: Record<string, unknown> }[];
let geminiCalls: { model: string; body: Record<string, unknown> }[];
let geminiFail = false;

const ANALYZE = {
  isProductQuery: true,
  normalizedQuery: "cuffie noise cancelling",
  category: "headphones",
  complexity: "simple",
  needsLiveData: false,
  questions: [
    { id: "budget", text: "Budget?", allowMultiple: false, options: [{ id: "lt150", label: "< 150 €" }, { id: "150_300", label: "150-300 €" }] },
    { id: "use", text: "Uso?", allowMultiple: true, options: [{ id: "travel", label: "Viaggi" }, { id: "sport", label: "Sport" }] },
  ],
};
const RECOMMEND = {
  newPick: { title: "Sony WH-1000XM6", brand: "Sony", model: "WH-1000XM6", priceMin: 290, priceMax: 330, highlights: ["ANC top", "30h"], searchQuery: "Sony WH-1000XM6" },
  usedPick: { ebayCandidateId: "e1", title: "Sony WH-1000XM5", brand: "Sony", model: "WH-1000XM5", fairPriceMin: 150, fairPriceMax: 200, highlights: ["ANC ottimo"], checklist: ["Batteria", "Cuscinetti"], searchQuery: "Sony WH-1000XM5" },
  verdict: "Nuovo se vuoi il meglio, usato XM5 per risparmiare 120 €.",
};

beforeEach(() => {
  const ctxless = {};
  void ctxless;
  env = {
    DB: fakeD1(),
    CACHE: fakeKV(),
    SESSIONS: fakeKV(),
    BOT_TOKEN: BOT,
    TELEGRAM_WEBHOOK_SECRET: "whsec",
    GEMINI_API_KEY: "gk",
    EBAY_CLIENT_ID: "id",
    EBAY_CLIENT_SECRET: "sec",
    WEB_ORIGIN: "https://duopick.pages.dev",
    INIT_DATA_MAX_AGE_SEC: "86400",
    ENVIRONMENT: "test",
    BOT_USERNAME: "DuoPickBot",
    MINI_APP_SHORT_NAME: "app",
  };
  tgCalls = [];
  geminiCalls = [];
  geminiFail = false;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("generativelanguage")) {
      const body = JSON.parse(String(init!.body));
      const model = decodeURIComponent(url.split("/models/")[1]!.split(":")[0]!);
      geminiCalls.push({ model, body });
      if (geminiFail) return new Response("down", { status: 503 });
      const sys: string = body.systemInstruction.parts[0].text;
      const userText: string = body.contents[0].parts[0].text;
      const q = /"""(.*)"""/.exec(userText)?.[1]?.toLowerCase().replace(/\s+/g, " ") ?? "";
      const out = sys.includes("profilazione") ? { ...ANALYZE, normalizedQuery: q } : RECOMMEND;
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 200 } });
    }
    if (url.includes("/identity/v1/oauth2/token")) return Response.json({ access_token: "ebtok", expires_in: 7200 });
    if (url.includes("/buy/browse/v1/item_summary/search")) {
      return Response.json({
        itemSummaries: [{ itemId: "v1|1|0", title: "Sony WH-1000XM5 nere", price: { value: "175.00", currency: "EUR" }, condition: "Usato", itemWebUrl: "https://www.ebay.it/itm/1", seller: { feedbackPercentage: "99.5" } }],
      });
    }
    if (url.startsWith("https://api.telegram.org/")) {
      const method = url.split("/").pop()!;
      const body = JSON.parse(String(init?.body ?? "{}"));
      tgCalls.push({ method, body });
      return Response.json({ ok: true, result: method === "createInvoiceLink" ? "https://t.me/$inv" : true });
    }
    throw new Error(`unexpected fetch ${url}`);
  }));
});

async function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  const { ctx, flush } = fakeCtx();
  const res = await app.request(
    path,
    { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", Authorization: `tma ${await initData()}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
    ctx,
  );
  await flush();
  return { status: res.status, json: (await res.json()) as any };
}

const webhook = (update: unknown) => call("/webhook", update, { "X-Telegram-Bot-Api-Secret-Token": "whsec", Authorization: "" });

describe("flusso completo", () => {
  it("analyze -> recommend -> crediti, cache, ripetizione gratuita", async () => {
    const a = await call("/analyze-query", { query: "Cuffie noise cancelling" });
    expect(a.status).toBe(200);
    expect(a.json.questions).toHaveLength(2);
    expect(geminiCalls[0]!.model).toBe("gemini-2.5-flash-lite".replace("2.5", "3.5")); // default lite
    expect(geminiCalls[0]!.body.tools).toBeUndefined(); // fase 1 mai grounding

    const r = await call("/recommend", { searchId: a.json.searchId, answers: { budget: ["150_300"], use: ["travel", "sport"] } });
    expect(r.status).toBe(200);
    expect(r.json.newPick).toMatchObject({ condition: "new", title: "Sony WH-1000XM6", price: { amount: 290, currency: "EUR" } });
    expect(r.json.usedPick).toMatchObject({ condition: "used", source: "ebay", price: { amount: 175 }, url: "https://www.ebay.it/itm/1", priceIsLive: true });
    expect(r.json.usedPick.marketplaceLinks.map((l: any) => l.name)).toContain("Subito");
    expect(r.json.credits.freeRemainingToday).toBe(2);
    expect(r.json.cached).toBe(false);

    // Seconda ricerca identica (nuova sessione): analisi e raccomandazione dalla cache, 0 chiamate AI,
    // e non si paga di nuovo perché è la stessa ricerca dello stesso utente.
    const before = geminiCalls.length;
    const a2 = await call("/analyze-query", { query: "cuffie   NOISE cancelling" });
    const r2 = await call("/recommend", { searchId: a2.json.searchId, answers: { use: ["sport", "travel"], budget: "150_300" } });
    expect(geminiCalls.length).toBe(before);
    expect(r2.json.cached).toBe(true);
    expect(r2.json.credits.freeRemainingToday).toBe(2);

    // Replay della stessa searchId: idempotente.
    const r3 = await call("/recommend", { searchId: a.json.searchId, answers: {} });
    expect(r3.json.newPick.title).toBe("Sony WH-1000XM6");
    expect(r3.json.credits.freeRemainingToday).toBe(2);

    const db = (env.DB as any).raw;
    const log = db.prepare("SELECT phase, model, cache_hit FROM ai_cost_log ORDER BY id").all();
    expect(log.map((l: any) => `${l.phase}:${l.cache_hit}`)).toEqual(["analyze:0", "recommend:0", "analyze:1", "recommend:1"]);
  });

  it("402 dopo 3 ricerche gratuite, poi crediti acquistati", async () => {
    for (const q of ["frullatore", "tostapane", "bollitore"]) {
      const a = await call("/analyze-query", { query: q });
      const r = await call("/recommend", { searchId: a.json.searchId, answers: { budget: "lt150" } });
      expect(r.status).toBe(200);
    }
    const blocked = await call("/analyze-query", { query: "microonde" });
    expect(blocked.status).toBe(402);
    expect(blocked.json.error).toBe("no_credits");

    // Pagamento Stars: pre-checkout + successful_payment (con retry duplicato)
    const inv = await call("/payments/invoice", { productId: "pack_10" });
    expect(inv.json.invoiceLink).toBe("https://t.me/$inv");
    const payload = tgCalls.find((c) => c.method === "createInvoiceLink")!.body;
    expect(payload).toMatchObject({ currency: "XTR", prices: [{ amount: 50 }] });

    await webhook({ update_id: 1, pre_checkout_query: { id: "pc1", from: USER, currency: "XTR", total_amount: 50, invoice_payload: payload.payload } });
    expect(tgCalls.at(-1)).toMatchObject({ method: "answerPreCheckoutQuery", body: { ok: true } });
    await webhook({ update_id: 2, pre_checkout_query: { id: "pc2", from: USER, currency: "XTR", total_amount: 1, invoice_payload: payload.payload } });
    expect(tgCalls.at(-1)).toMatchObject({ method: "answerPreCheckoutQuery", body: { ok: false } });

    const paid = { update_id: 3, message: { message_id: 1, from: USER, chat: { id: 42, type: "private" }, successful_payment: { currency: "XTR", total_amount: 50, invoice_payload: payload.payload, telegram_payment_charge_id: "ch_1" } } };
    expect((await webhook(paid)).status).toBe(200);
    await webhook(paid); // retry Telegram
    const me = await call("/me");
    expect(me.json.credits.paidCredits).toBe(10);

    const a = await call("/analyze-query", { query: "microonde" });
    const r = await call("/recommend", { searchId: a.json.searchId, answers: {} });
    expect(r.status).toBe(200);
    expect(r.json.credits.paidCredits).toBe(9);
  });

  it("errore AI: credito restituito e 502", async () => {
    const a = await call("/analyze-query", { query: "monitor 4k" });
    geminiFail = true;
    const r = await call("/recommend", { searchId: a.json.searchId, answers: {} });
    expect(r.status).toBe(502);
    expect(r.json.credits.freeRemainingToday).toBe(3);
    // ha provato tutta la catena flash->...->lite? no: ricerca semplice => catena lite
    expect(new Set(geminiCalls.slice(1).map((c) => c.model)).size).toBeGreaterThan(1);
  });

  it("condivisione: inline query + chosen_inline_result => +1 una volta al giorno", async () => {
    const a = await call("/analyze-query", { query: "zaino trekking" });
    await call("/recommend", { searchId: a.json.searchId, answers: {} });
    const s = await call("/share-bonus", { searchId: a.json.searchId });
    expect(s.json.inlineQuery).toBe(`r_${a.json.searchId}`);
    expect(s.json.bonusAvailable).toBe(true);

    await webhook({ update_id: 10, inline_query: { id: "iq", from: USER, query: s.json.inlineQuery } });
    const ans = tgCalls.at(-1)!;
    expect(ans.method).toBe("answerInlineQuery");
    expect((ans.body.results as any[])[0].input_message_content.message_text).toContain("Sony WH-1000XM6");

    await webhook({ update_id: 11, chosen_inline_result: { result_id: `r_${a.json.searchId}`, from: USER, query: s.json.inlineQuery } });
    await webhook({ update_id: 12, chosen_inline_result: { result_id: `r_${a.json.searchId}`, from: USER, query: s.json.inlineQuery } });
    const me = await call("/me");
    expect(me.json.credits.freeRemainingToday).toBe(3); // 3 + 1 bonus - 1 usata
    expect(me.json.credits.shareBonusAvailable).toBe(false);
  });

  it("webhook rifiuta secret errato e initData non firmato", async () => {
    const bad = await call("/webhook", { update_id: 1 }, { "X-Telegram-Bot-Api-Secret-Token": "nope" });
    expect(bad.status).toBe(401);
    const { ctx } = fakeCtx();
    const res = await app.request("/analyze-query", { method: "POST", headers: { Authorization: "tma user=%7B%7D&hash=abc" }, body: "{}" }, env, ctx);
    expect(res.status).toBe(401);
  });
});
