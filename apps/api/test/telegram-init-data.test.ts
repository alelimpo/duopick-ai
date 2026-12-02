import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InitDataError, dataCheckString, validateInitData } from "../src/lib/telegram-init-data";

const BOT_TOKEN = "123456:TEST-token";
const NOW = 1_764_000_000;

/** Firma di riferimento indipendente con node:crypto (non riusa il codice sotto test). */
function sign(params: URLSearchParams, token = BOT_TOKEN): string {
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  return createHmac("sha256", secret).update(dataCheckString(params)).digest("hex");
}

function makeInitData(overrides: Record<string, string> = {}, token = BOT_TOKEN): string {
  const p = new URLSearchParams({
    query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
    user: JSON.stringify({ id: 279058397, first_name: "Vladislav", username: "vdkfrost", language_code: "it" }),
    auth_date: String(NOW - 60),
    ...overrides,
  });
  p.set("hash", sign(p, token));
  return p.toString();
}

describe("validateInitData", () => {
  it("accetta initData firmato correttamente", async () => {
    const r = await validateInitData(makeInitData(), BOT_TOKEN, { maxAgeSec: 86400, now: NOW });
    expect(r.user.id).toBe(279058397);
    expect(r.user.language_code).toBe("it");
    expect(r.authDate).toBe(NOW - 60);
  });

  it("rifiuta un hash firmato con un altro bot", async () => {
    const data = makeInitData({}, "999:OTHER");
    await expect(validateInitData(data, BOT_TOKEN, { maxAgeSec: 0, now: NOW })).rejects.toMatchObject({ code: "bad_hash" });
  });

  it("rifiuta dati manomessi dopo la firma", async () => {
    const p = new URLSearchParams(makeInitData());
    p.set("user", JSON.stringify({ id: 1, first_name: "Evil" }));
    await expect(validateInitData(p.toString(), BOT_TOKEN, { maxAgeSec: 0, now: NOW })).rejects.toMatchObject({ code: "bad_hash" });
  });

  it("rifiuta initData scaduto", async () => {
    const data = makeInitData({ auth_date: String(NOW - 90_000) });
    await expect(validateInitData(data, BOT_TOKEN, { maxAgeSec: 86400, now: NOW })).rejects.toMatchObject({ code: "expired" });
  });

  it("rifiuta initData mancante o senza hash", async () => {
    await expect(validateInitData("", BOT_TOKEN, { maxAgeSec: 0 })).rejects.toBeInstanceOf(InitDataError);
    await expect(validateInitData("auth_date=1", BOT_TOKEN, { maxAgeSec: 0 })).rejects.toMatchObject({ code: "missing_hash" });
  });

  it("ignora i campi signature/extra purché firmati", async () => {
    const data = makeInitData({ signature: "abc", start_param: "ref_42" });
    const r = await validateInitData(data, BOT_TOKEN, { maxAgeSec: 86400, now: NOW });
    expect(r.params.get("start_param")).toBe("ref_42");
  });
});
