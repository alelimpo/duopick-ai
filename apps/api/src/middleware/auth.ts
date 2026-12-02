import { AUTH_SCHEME } from "@duopick/shared";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../env";
import { InitDataError, parseInitDataUnsafe, validateInitData } from "../lib/telegram-init-data";

/**
 * Richiede `Authorization: tma <initData>` firmato da Telegram.
 * Imposta `c.get("tgUser")` (TelegramUser) e `c.get("initData")` (URLSearchParams).
 * Risponde 401 `{ error: "unauthorized", message: <motivo> }` se non valido.
 */
export const requireTelegramAuth = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const [scheme, ...rest] = header.split(" ");
  const raw = scheme?.toLowerCase() === AUTH_SCHEME ? rest.join(" ").trim() : "";

  try {
    const devBypass = c.env.DEV_BYPASS_AUTH === "1" && c.env.ENVIRONMENT !== "production";
    const result = devBypass && raw
      ? parseInitDataUnsafe(raw)
      : await validateInitData(raw, c.env.BOT_TOKEN, {
          maxAgeSec: Number(c.env.INIT_DATA_MAX_AGE_SEC ?? 86400),
        });
    c.set("tgUser", result.user);
    c.set("initData", result.params);
  } catch (err) {
    if (err instanceof InitDataError) {
      return c.json({ error: "unauthorized", message: err.code }, 401);
    }
    throw err;
  }
  await next();
});
