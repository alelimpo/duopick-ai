import {
  COUNTRIES,
  isCountry,
  isLang,
  type Country,
  type Currency,
  type Lang,
  type MeResponse,
  type UpdateLocaleRequest,
} from "@duopick/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppEnv } from "./env";
import { requireTelegramAuth } from "./middleware/auth";
import { getCreditsState } from "./lib/credits";
import { updateUserLocale, upsertTelegramUser } from "./lib/users";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  const origins = [c.env.WEB_ORIGIN];
  if (c.env.ENVIRONMENT !== "production") origins.push("http://localhost:5173");
  return cors({ origin: origins, allowHeaders: ["Authorization", "Content-Type"], maxAge: 86400 })(c, next);
});

app.get("/health", (c) => c.json({ ok: true, env: c.env.ENVIRONMENT }));

// Tutte le rotte sotto qui richiedono initData valido.
// (/webhook, chiamato da Telegram, è escluso: usa X-Telegram-Bot-Api-Secret-Token.)
const authed = new Hono<AppEnv>();
authed.use("*", requireTelegramAuth);

authed.get("/me", async (c) => {
  const tg = c.get("tgUser");
  const ipCountry = (c.req.raw as Request & { cf?: { country?: string } }).cf?.country ?? null;
  const user = await upsertTelegramUser(c.env.DB, tg, ipCountry);
  const body: MeResponse = {
    user: { id: user.id, firstName: user.first_name, username: user.username ?? undefined },
    locale: { lang: user.lang as Lang, country: user.country as Country, currency: user.currency as Currency },
    credits: await getCreditsState(c.env.DB, user),
  };
  return c.json(body);
});

authed.patch("/me/locale", async (c) => {
  const tg = c.get("tgUser");
  const req = await c.req.json<UpdateLocaleRequest>().catch(() => ({}) as UpdateLocaleRequest);
  if (req.lang !== undefined && !isLang(req.lang)) return c.json({ error: "bad_lang" }, 400);
  if (req.country !== undefined && !isCountry(req.country)) return c.json({ error: "bad_country" }, 400);

  const user = await upsertTelegramUser(c.env.DB, tg);
  const lang = (req.lang ?? user.lang) as Lang;
  const country = (req.country ?? user.country) as Country;
  const locale = { lang, country, currency: COUNTRIES[country].currency };
  await updateUserLocale(c.env.DB, user.id, locale);
  return c.json({ locale });
});

app.route("/", authed);

export default app;
