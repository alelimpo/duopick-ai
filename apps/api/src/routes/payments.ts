/**
 * GET  /payments/products  catalogo Telegram Stars
 * POST /payments/invoice   crea un link fattura XTR da aprire con WebApp.openInvoice()
 * L'accredito avviene SOLO nel webhook su successful_payment (mai dal client).
 */
import { STARS_PRODUCTS, type CreateInvoiceRequest, type CreateInvoiceResponse } from "@duopick/shared";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiException } from "../lib/errors";
import { upsertTelegramUser } from "../lib/users";
import { findProduct, makePayload, productTexts } from "../services/products";
import { tg } from "../services/telegram";

export const paymentRoutes = new Hono<AppEnv>();

paymentRoutes.get("/payments/products", async (c) => {
  const user = await upsertTelegramUser(c.env.DB, c.get("tgUser"));
  return c.json({
    products: STARS_PRODUCTS.map((p) => ({ ...p, ...productTexts(p.id, user.lang) })),
  });
});

paymentRoutes.post("/payments/invoice", async (c) => {
  const body = await c.req.json<CreateInvoiceRequest>().catch(() => null);
  const product = body?.productId ? findProduct(body.productId) : undefined;
  if (!product) throw new ApiException(400, "bad_request", "unknown productId");

  const user = await upsertTelegramUser(c.env.DB, c.get("tgUser"));
  const { title, description } = productTexts(product.id, user.lang);
  try {
    const invoiceLink = await tg<string>(c.env.BOT_TOKEN, "createInvoiceLink", {
      title,
      description,
      payload: makePayload(product.id, user.id),
      currency: "XTR", // Telegram Stars: provider_token non necessario
      prices: [{ label: title, amount: product.stars }],
    });
    return c.json({ invoiceLink } satisfies CreateInvoiceResponse);
  } catch (e) {
    console.error("createInvoiceLink failed", e);
    throw new ApiException(502, "upstream_error", "could not create invoice");
  }
});
