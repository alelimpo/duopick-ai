import {
  COUNTRIES, SUPPORTED_LANGS, detectLocale as sharedDetect,
  type Country, type Lang, type LocaleSettings,
} from "@duopick/shared";
import { tgLanguageCode } from "./telegram";

export const LANG_LABELS: Record<Lang, { label: string; flag: string }> = {
  it: { label: "Italiano", flag: "🇮🇹" },
  en: { label: "English", flag: "🇬🇧" },
  es: { label: "Español", flag: "🇪🇸" },
  fr: { label: "Français", flag: "🇫🇷" },
  de: { label: "Deutsch", flag: "🇩🇪" },
  pt: { label: "Português", flag: "🇵🇹" },
};

export const LANGS = SUPPORTED_LANGS;
export const COUNTRY_CODES = Object.keys(COUNTRIES) as Country[];

/** Emoji bandiera da codice ISO alpha-2 */
export function flagOf(country: string) {
  return country
    .toUpperCase()
    .replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
}

const STORAGE_KEY = "duopick.locale";

/**
 * Locale provvisorio mostrato subito all'avvio (prima di GET /me):
 * salvato in localStorage, altrimenti dedotto da language_code di Telegram.
 * Il server poi corregge il paese via IP Cloudflare e restituisce quello definitivo.
 */
export function initialLocale(): LocaleSettings {
  return loadSavedLocale() ?? sharedDetect(tgLanguageCode() ?? navigator.language);
}

export function loadSavedLocale(): LocaleSettings | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LocaleSettings) : null;
  } catch {
    return null;
  }
}

export function saveLocale(l: LocaleSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(l));
  } catch {
    /* noop */
  }
}

export function formatPrice(amount: number, currency: string, l: LocaleSettings) {
  try {
    return new Intl.NumberFormat(`${l.lang}-${l.country}`, {
      style: "currency",
      currency,
      maximumFractionDigits: amount >= 100 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

export function countryName(code: string, lang: Lang) {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
