import { useEffect, useState } from "react";
import { COUNTRIES, type Country, type Lang, type LocaleSettings } from "@duopick/shared";
import { Sheet } from "./Sheet";
import { useI18n } from "../i18n";
import { COUNTRY_CODES, LANGS, LANG_LABELS, countryName, flagOf } from "../lib/locale";
import { haptic } from "../lib/telegram";

export function SettingsSheet({ open, locale, onClose, onSave }: {
  open: boolean;
  locale: LocaleSettings;
  onClose: () => void;
  onSave: (l: LocaleSettings) => void;
}) {
  const { t } = useI18n();
  const [lang, setLang] = useState<Lang>(locale.lang);
  const [country, setCountry] = useState<Country>(locale.country);
  useEffect(() => {
    if (open) {
      setLang(locale.lang);
      setCountry(locale.country);
    }
  }, [open, locale]);

  const chip = (active: boolean) =>
    `pressable rounded-xl px-3 py-2 text-sm font-medium ${active ? "bg-button text-button-text" : "bg-bg2"}`;

  return (
    <Sheet open={open} onClose={onClose} title={t("settings")}>
      <p className="mb-2 text-xs font-semibold uppercase text-hint">{t("language")}</p>
      <div className="mb-5 flex flex-wrap gap-2">
        {LANGS.map((l) => (
          <button key={l} className={chip(l === lang)} onClick={() => { haptic("select"); setLang(l); }}>
            {LANG_LABELS[l].flag} {LANG_LABELS[l].label}
          </button>
        ))}
      </div>
      <p className="mb-2 text-xs font-semibold uppercase text-hint">{t("country")} · {t("currency")}</p>
      <div className="mb-6 grid grid-cols-2 gap-2">
        {COUNTRY_CODES.map((c) => (
          <button key={c} className={`${chip(c === country)} flex items-center justify-between text-left`} onClick={() => { haptic("select"); setCountry(c); }}>
            <span className="truncate">{flagOf(c)} {countryName(c, lang)}</span>
            <span className="ml-2 shrink-0 text-xs opacity-70">{COUNTRIES[c].currency}</span>
          </button>
        ))}
      </div>
      <button
        className="pressable h-12 w-full rounded-xl bg-button font-semibold text-button-text"
        onClick={() => onSave({ lang, country, currency: COUNTRIES[country].currency })}
      >
        {t("save")}
      </button>
    </Sheet>
  );
}
