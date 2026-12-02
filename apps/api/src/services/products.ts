import { STARS_PRODUCTS, type ProductId, type StarsProduct } from "@duopick/shared";

export function findProduct(id: string): StarsProduct | undefined {
  return STARS_PRODUCTS.find((p) => p.id === id);
}

/** Testi della fattura (title max 32, description max 255 caratteri). */
const TEXTS: Record<string, Record<ProductId, [title: string, description: string]>> = {
  it: {
    pack_10: ["10 ricerche DuoPick", "10 ricerche extra senza scadenza. Ogni ricerca ti dà il miglior prodotto nuovo e il miglior usato."],
    pack_50: ["50 ricerche DuoPick", "50 ricerche extra senza scadenza. Ogni ricerca ti dà il miglior prodotto nuovo e il miglior usato."],
    pass_30d: ["Pass DuoPick 30 giorni", "Ricerche illimitate per 30 giorni (uso corretto: fino a 50 al giorno)."],
  },
  en: {
    pack_10: ["10 DuoPick searches", "10 extra searches that never expire. Each search gives you the best new and the best used product."],
    pack_50: ["50 DuoPick searches", "50 extra searches that never expire. Each search gives you the best new and the best used product."],
    pass_30d: ["DuoPick 30-day pass", "Unlimited searches for 30 days (fair use: up to 50 per day)."],
  },
  es: {
    pack_10: ["10 búsquedas DuoPick", "10 búsquedas extra sin caducidad. Cada búsqueda te da el mejor producto nuevo y el mejor usado."],
    pack_50: ["50 búsquedas DuoPick", "50 búsquedas extra sin caducidad. Cada búsqueda te da el mejor producto nuevo y el mejor usado."],
    pass_30d: ["Pase DuoPick 30 días", "Búsquedas ilimitadas durante 30 días (uso justo: hasta 50 al día)."],
  },
  fr: {
    pack_10: ["10 recherches DuoPick", "10 recherches en plus, sans expiration. Chaque recherche donne le meilleur produit neuf et d'occasion."],
    pack_50: ["50 recherches DuoPick", "50 recherches en plus, sans expiration. Chaque recherche donne le meilleur produit neuf et d'occasion."],
    pass_30d: ["Pass DuoPick 30 jours", "Recherches illimitées pendant 30 jours (usage raisonnable : 50 par jour)."],
  },
  de: {
    pack_10: ["10 DuoPick-Suchen", "10 zusätzliche Suchen ohne Ablauf. Jede Suche liefert das beste neue und das beste gebrauchte Produkt."],
    pack_50: ["50 DuoPick-Suchen", "50 zusätzliche Suchen ohne Ablauf. Jede Suche liefert das beste neue und das beste gebrauchte Produkt."],
    pass_30d: ["DuoPick 30-Tage-Pass", "Unbegrenzte Suchen für 30 Tage (Fair Use: bis zu 50 pro Tag)."],
  },
  pt: {
    pack_10: ["10 pesquisas DuoPick", "10 pesquisas extra sem validade. Cada pesquisa dá o melhor produto novo e o melhor usado."],
    pack_50: ["50 pesquisas DuoPick", "50 pesquisas extra sem validade. Cada pesquisa dá o melhor produto novo e o melhor usado."],
    pass_30d: ["Passe DuoPick 30 dias", "Pesquisas ilimitadas por 30 dias (uso justo: até 50 por dia)."],
  },
};

export function productTexts(id: ProductId, lang: string): { title: string; description: string } {
  const [title, description] = (TEXTS[lang] ?? TEXTS.en!)[id];
  return { title, description };
}

/** Payload fattura (max 128 byte): "<productId>:<userId>:<nonce>". */
export function makePayload(productId: ProductId, userId: number): string {
  return `${productId}:${userId}:${crypto.randomUUID().slice(0, 8)}`;
}

export function parsePayload(payload: string): { productId: string; userId: number } | null {
  const [productId, uid] = payload.split(":");
  const userId = Number(uid);
  if (!productId || !Number.isSafeInteger(userId)) return null;
  return { productId, userId };
}
