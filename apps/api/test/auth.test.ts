import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv, Bindings } from "../src/env";
import { requireTelegramAuth } from "../src/middleware/auth";
import { dataCheckString } from "../src/lib/telegram-init-data";

const BOT_TOKEN = "42:secret";

function signed(user: object): string {
  const p = new URLSearchParams({ user: JSON.stringify(user), auth_date: String(Math.floor(Date.now() / 1000)) });
  const secret = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  p.set("hash", createHmac("sha256", secret).update(dataCheckString(p)).digest("hex"));
  return p.toString();
}

function app() {
  const a = new Hono<AppEnv>();
  a.use("*", requireTelegramAuth);
  a.get("/whoami", (c) => c.json(c.get("tgUser")));
  return a;
}

const env = (extra: Partial<Bindings> = {}) =>
  ({ BOT_TOKEN, INIT_DATA_MAX_AGE_SEC: "86400", ENVIRONMENT: "production", ...extra }) as Bindings;

describe("requireTelegramAuth", () => {
  it("imposta tgUser con initData valido", async () => {
    const res = await app().request("/whoami", { headers: { Authorization: `tma ${signed({ id: 7, first_name: "A" })}` } }, env());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 7, first_name: "A" });
  });

  it("401 senza header", async () => {
    const res = await app().request("/whoami", {}, env());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized", message: "missing" });
  });

  it("401 con schema sbagliato", async () => {
    const res = await app().request("/whoami", { headers: { Authorization: `Bearer ${signed({ id: 7, first_name: "A" })}` } }, env());
    expect(res.status).toBe(401);
  });

  it("DEV_BYPASS_AUTH non ha effetto in produzione", async () => {
    const unsigned = new URLSearchParams({ user: JSON.stringify({ id: 1, first_name: "Dev" }), auth_date: "1" }).toString();
    const prod = await app().request("/whoami", { headers: { Authorization: `tma ${unsigned}` } }, env({ DEV_BYPASS_AUTH: "1" }));
    expect(prod.status).toBe(401);
    const dev = await app().request(
      "/whoami",
      { headers: { Authorization: `tma ${unsigned}` } },
      env({ DEV_BYPASS_AUTH: "1", ENVIRONMENT: "development" }),
    );
    expect(dev.status).toBe(200);
  });
});
