/** Lingue UI supportate. Aggiungere qui una lingua = aggiungere le traduzioni nel frontend. */
export const SUPPORTED_LANGS = ["it", "en", "es", "fr", "de", "pt"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];
export const DEFAULT_LANG: Lang = "en";

/** Paesi supportati con valuta e marketplace eBay corrispondente (header X-EBAY-C-MARKETPLACE-ID). */
export const COUNTRIES = {
  IT: { currency: "EUR", ebayMarketplace: "EBAY_IT", defaultLang: "it" },
  ES: { currency: "EUR", ebayMarketplace: "EBAY_ES", defaultLang: "es" },
  FR: { currency: "EUR", ebayMarketplace: "EBAY_FR", defaultLang: "fr" },
  DE: { currency: "EUR", ebayMarketplace: "EBAY_DE", defaultLang: "de" },
  AT: { currency: "EUR", ebayMarketplace: "EBAY_AT", defaultLang: "de" },
  BE: { currency: "EUR", ebayMarketplace: "EBAY_BE", defaultLang: "fr" },
  NL: { currency: "EUR", ebayMarketplace: "EBAY_NL", defaultLang: "en" },
  IE: { currency: "EUR", ebayMarketplace: "EBAY_IE", defaultLang: "en" },
  PT: { currency: "EUR", ebayMarketplace: null, defaultLang: "pt" },
  GB: { currency: "GBP", ebayMarketplace: "EBAY_GB", defaultLang: "en" },
  CH: { currency: "CHF", ebayMarketplace: "EBAY_CH", defaultLang: "de" },
  PL: { currency: "PLN", ebayMarketplace: "EBAY_PL", defaultLang: "en" },
  US: { currency: "USD", ebayMarketplace: "EBAY_US", defaultLang: "en" },
  CA: { currency: "CAD", ebayMarketplace: "EBAY_CA", defaultLang: "en" },
  AU: { currency: "AUD", ebayMarketplace: "EBAY_AU", defaultLang: "en" },
  BR: { currency: "BRL", ebayMarketplace: null, defaultLang: "pt" },
  MX: { currency: "MXN", ebayMarketplace: null, defaultLang: "es" },
} as const satisfies Record<string, { currency: string; ebayMarketplace: string | null; defaultLang: Lang }>;

export type Country = keyof typeof COUNTRIES;
export type Currency = (typeof COUNTRIES)[Country]["currency"];
export const DEFAULT_COUNTRY: Country = "US";

export interface LocaleSettings {
  lang: Lang;
  country: Country;
  currency: Currency;
}

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (SUPPORTED_LANGS as readonly string[]).includes(v);
}

export function isCountry(v: unknown): v is Country {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(COUNTRIES, v);
}

/**
 * Deduce lingua/paese/valuta.
 * - `languageCode`: `user.language_code` di Telegram initData (es. "it", "en-GB", "pt-br").
 * - `ipCountry`: `request.cf.country` di Cloudflare (initData NON contiene il paese).
 * Priorità paese: IP Cloudflare → regione del language_code → paese "naturale" della lingua → US.
 */
export function detectLocale(languageCode?: string | null, ipCountry?: string | null): LocaleSettings {
  const [rawLang, rawRegion] = (languageCode ?? "").toLowerCase().split(/[-_]/);
  const lang: Lang = isLang(rawLang) ? rawLang : DEFAULT_LANG;

  const fromIp = ipCountry?.toUpperCase();
  const fromRegion = rawRegion?.toUpperCase();
  const fromLang = (Object.keys(COUNTRIES) as Country[]).find(
    (c) => c === rawLang?.toUpperCase() && COUNTRIES[c].defaultLang === lang,
  );

  const country: Country = isCountry(fromIp)
    ? fromIp
    : isCountry(fromRegion)
      ? fromRegion
      : (fromLang ?? DEFAULT_COUNTRY);

  return { lang, country, currency: COUNTRIES[country].currency };
}
