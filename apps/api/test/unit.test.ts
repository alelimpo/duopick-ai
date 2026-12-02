import { describe, expect, it, vi, afterEach } from "vitest";
import { costMicros, decideRoute, modelChain, runAi, type AiCallContext } from "../src/services/aiRouter";
import { extractJson, generateJson } from "../src/services/gemini";
import { bestMatch, toCandidates } from "../src/services/ebay";
import { newLinks, usedLinks } from "../src/services/marketplaces";
import { budgetCap } from "../src/services/recommend";
import { sanitizeQuestions } from "../src/routes/search";
import { normalizeQuery } from "../src/lib/hash";
import { fakeD1, fakeKV } from "./fakes";
import type { Bindings } from "../src/env";

afterEach(() => vi.restoreAllMocks());

describe("decideRoute", () => {
  const now = new Date("2026-12-02");
  it("fase 1 sempre Flash-Lite senza grounding", () => {
    expect(decideRoute({ phase: "analyze", query: "iphone 18 appena uscito 2026", now })).toMatchObject({ tier: "lite", grounding: false });
  });
  it("ricerca semplice -> lite, niente grounding", () => {
    expect(decideRoute({ phase: "recommend", query: "aspirapolvere senza fili", answersCount: 3, now })).toMatchObject({ tier: "lite", grounding: false });
  });
  it("confronto -> flash", () => {
    expect(decideRoute({ phase: "recommend", query: "sony a7 iv vs canon r6", now }).tier).toBe("flash");
  });
  it("modello complesso -> flash", () => {
    expect(decideRoute({ phase: "recommend", query: "e-bike", modelSaysComplex: true, now }).tier).toBe("flash");
  });
  it("grounding solo per dati live o prodotti recenti", () => {
    expect(decideRoute({ phase: "recommend", query: "nuovo modello pixel", now }).grounding).toBe(true);
    expect(decideRoute({ phase: "recommend", query: "galaxy s27 2027", now }).grounding).toBe(true);
    expect(decideRoute({ phase: "recommend", query: "lavatrice 2019", now }).grounding).toBe(false);
    expect(decideRoute({ phase: "recommend", query: "tv oled", modelSaysLiveData: true, now }).grounding).toBe(true);
  });
  it("budget superato forza lite senza grounding", () => {
    expect(decideRoute({ phase: "recommend", query: "a vs b appena uscito", budgetExceeded: true, now })).toMatchObject({ tier: "lite", grounding: false });
  });
});

describe("modelChain", () => {
  it("default e override", () => {
    expect(modelChain({}, "lite")[0]).toBe("gemini-3.5-flash-lite");
    expect(modelChain({}, "flash")[0]).toBe("gemini-3.8-flash");
    const c = modelChain({ GEMINI_MODEL_LITE: "a-lite", GEMINI_MODEL_FLASH: "b", GEMINI_MODEL_FALLBACKS: "c-lite,d" }, "flash");
    expect(c).toEqual(["b", "c-lite", "d", "a-lite"]);
    expect(modelChain({ GEMINI_MODEL_LITE: "a-lite", GEMINI_MODEL_FLASH: "b", GEMINI_MODEL_FALLBACKS: "c-lite,d" }, "lite")).toEqual(["a-lite", "c-lite", "b"]);
  });
});

describe("costMicros", () => {
  it("token + query di ricerca", () => {
    // 1000 in * 0.25 + 1000 out * 1.5 = 0.00175 $ + 2 query * 0.014 $
    expect(costMicros("gemini-3.5-flash-lite", { inputTokens: 1000, outputTokens: 1000, searchQueries: 2 })).toBe(1750 + 28000);
    expect(costMicros("x", { inputTokens: 1e6, outputTokens: 0, searchQueries: 0 }, '{"x":{"in":2,"out":3}}')).toBe(2_000_000);
  });
});

describe("gemini", () => {
  it("estrae JSON anche da code fence", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Ecco: {"a":2} fine')).toEqual({ a: 2 });
  });
  it("salta le parti di thinking e somma i token", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.generationConfig.responseJsonSchema).toBeDefined();
      expect(body.tools).toEqual([{ googleSearch: {} }]);
      return Response.json({
        candidates: [{ content: { parts: [{ text: "ragiono...", thought: true }, { text: '{"ok":true}' }] }, groundingMetadata: { webSearchQueries: ["a"], groundingChunks: [{ web: { uri: "https://x", title: "X" } }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 7 },
      });
    }));
    const r = await generateJson<{ ok: boolean }>("k", { model: "m", system: "s", prompt: "p", schema: {}, grounding: true });
    expect(r.data).toEqual({ ok: true });
    expect(r.usage).toEqual({ inputTokens: 10, outputTokens: 12, searchQueries: 1 });
    expect(r.sources[0]?.uri).toBe("https://x");
  });
});

function ctxFor(env: Partial<Bindings>) {
  const pending: Promise<unknown>[] = [];
  const db = fakeD1();
  db.raw.exec("INSERT INTO users (id, first_name) VALUES (1, 'T')");
  const ctx: AiCallContext = {
    env: { DB: db, CACHE: fakeKV(), GEMINI_API_KEY: "k", ...env } as Bindings,
    waitUntil: (p) => pending.push(p),
    userId: 1,
    searchId: null,
    phase: "recommend",
    day: "2026-12-02",
  };
  return { ctx, flush: () => Promise.allSettled(pending) };
}

const okBody = (obj: unknown) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } });

describe("runAi fallback", () => {
  it("429 sul primo modello -> passa al successivo e mette il primo in cooldown", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const model = decodeURIComponent(url.split("/models/")[1]!.split(":")[0]!);
      calls.push(model);
      return model === "gemini-3.5-flash-lite" ? new Response("quota", { status: 429 }) : okBody({ v: 1 });
    }));
    const { ctx, flush } = ctxFor({});
    const r = await runAi<{ v: number }>(ctx, { tier: "lite", complexity: "simple", grounding: false, reasons: [] }, { system: "", prompt: "", schema: {} });
    await flush();
    expect(r.model).toBe("gemini-3.1-flash-lite");
    expect(r.fallbackUsed).toBe(true);
    expect(calls).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
    expect(await ctx.env.CACHE.get("cool:gemini-3.5-flash-lite")).toBe("1");

    // Richiesta successiva: il modello in cooldown viene saltato subito.
    calls.length = 0;
    await runAi(ctx, { tier: "lite", complexity: "simple", grounding: false, reasons: [] }, { system: "", prompt: "", schema: {} });
    expect(calls).toEqual(["gemini-3.1-flash-lite"]);
    await flush();
    const logs = (ctx.env.DB as unknown as { raw: import("node:sqlite").DatabaseSync }).raw.prepare("select model, error from ai_cost_log").all();
    expect(logs.length).toBe(3);
  });

  it("grounding+schema rifiutato (400) -> riprova con schema nel prompt sullo stesso modello", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body));
      bodies.push(b);
      return b.generationConfig.responseJsonSchema ? new Response("unsupported", { status: 400 }) : okBody({ v: 2 });
    }));
    const { ctx, flush } = ctxFor({});
    const r = await runAi<{ v: number }>(ctx, { tier: "flash", complexity: "complex", grounding: true, reasons: [] }, { system: "", prompt: "", schema: { type: "object" } });
    await flush();
    expect(r.data.v).toBe(2);
    expect(r.grounded).toBe(true);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.tools).toEqual([{ googleSearch: {} }]);
  });

  it("401 (chiave sbagliata) non prova altri modelli", async () => {
    const f = vi.fn(async () => new Response("bad key", { status: 401 }));
    vi.stubGlobal("fetch", f);
    const { ctx } = ctxFor({});
    await expect(runAi(ctx, { tier: "lite", complexity: "simple", grounding: false, reasons: [] }, { system: "", prompt: "", schema: {} })).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("helpers", () => {
  it("normalizeQuery", () => expect(normalizeQuery("  iPhone 15  PRO!! ")).toBe("iphone 15 pro"));
  it("budgetCap", () => {
    const a = (answer: string) => [{ questionId: "budget", question: "", optionIds: [], answer }];
    expect(budgetCap(a("< 200 €"))).toBe(200);
    expect(budgetCap(a("200-400 €"))).toBe(400);
    expect(budgetCap(a("1.000 - 1.500 €"))).toBe(1500);
    expect(budgetCap(a("Oltre 800 €"))).toBeUndefined();
    expect(budgetCap([])).toBeUndefined();
  });
  it("sanitizeQuestions limita e ripulisce", () => {
    const q = sanitizeQuestions([
      { id: "Budget!", text: "Budget?", allowMultiple: false, options: [{ id: "a", label: "A" }, { id: "a", label: "dup" }, { id: "b", label: "B" }] },
      { id: "x", text: "una sola opzione", allowMultiple: false, options: [{ id: "a", label: "A" }] },
      ...Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, text: "t", allowMultiple: true, options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] })),
    ]);
    expect(q).toHaveLength(4);
    expect(q[0]).toMatchObject({ id: "budget_", options: [{ id: "a" }, { id: "b" }] });
  });
  it("eBay: filtra feedback basso e ricambi, bestMatch sceglie il più economico nel range", () => {
    const c = toCandidates(
      [
        { itemId: "1", title: "iPhone 14 128GB", price: { value: "420", currency: "EUR" }, itemWebUrl: "u1", seller: { feedbackPercentage: "99.1" } },
        { itemId: "2", title: "iPhone 14 128GB", price: { value: "380", currency: "EUR" }, itemWebUrl: "u2", seller: { feedbackPercentage: "80" } },
        { itemId: "3", title: "iPhone 14 rotto", price: { value: "90", currency: "EUR" }, itemWebUrl: "u3", conditionId: "7000" },
        { itemId: "4", title: "Apple iPhone 14 256GB", price: { value: "450", currency: "EUR" }, itemWebUrl: "u4", itemAffiliateWebUrl: "aff4" },
      ],
      10,
    );
    expect(c.map((x) => x.itemId)).toEqual(["1", "4"]);
    expect(c[1]!.url).toBe("aff4");
    expect(bestMatch(c, "iphone 14", { min: 380, max: 460 })?.itemId).toBe("1");
    expect(bestMatch(c, "iphone 15", { min: 380, max: 460 })).toBeNull();
  });
  it("link marketplace per paese", () => {
    const it = usedLinks({ EBAY_CAMPAIGN_ID: "123" }, "IT", "iphone 14", "smartphone");
    expect(it.map((l) => l.name)).toEqual(["eBay", "Subito", "Vinted", "Back Market", "Facebook Marketplace"]);
    expect(it[0]!.url).toContain("www.ebay.it/sch/i.html?_nkw=iphone+14&LH_ItemCondition=3000");
    expect(it[0]!.affiliate).toBe(true);
    expect(usedLinks({}, "BE", "x", "")[0]!.url).toContain("https://befr.ebay.be/");
    expect(usedLinks({}, "DE", "Sony WH 1000", "").find((l) => l.name === "Kleinanzeigen")!.url).toBe("https://www.kleinanzeigen.de/s-sony-wh-1000/k0");
    const n = newLinks({ AMAZON_TAGS: '{"IT":"duo-21"}' }, "IT", "it", "iphone 16");
    expect(n[0]).toMatchObject({ name: "Amazon", affiliate: true });
    expect(n[0]!.url).toBe("https://www.amazon.it/s?k=iphone%2016&tag=duo-21");
  });
});
