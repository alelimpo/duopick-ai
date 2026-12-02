import type { CreditsState, LocaleSettings } from "@duopick/shared";
import { flagOf } from "../lib/locale";
import { useI18n } from "../i18n";
import { totalCredits, passActive } from "../lib/credits";

export function Header({ locale, credits, onLocale, onCredits, onHome }: {
  locale: LocaleSettings;
  credits: CreditsState | null;
  onLocale: () => void;
  onCredits: () => void;
  onHome: () => void;
}) {
  const { t } = useI18n();
  const pass = credits && passActive(credits);
  const n = credits ? totalCredits(credits) : null;
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-2 bg-bg2/90 px-4 py-3 backdrop-blur">
      <button onClick={onHome} className="pressable flex items-center gap-2" aria-label="DuoPick AI">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-button text-sm font-black text-button-text">2</span>
        <span className="text-base font-extrabold tracking-tight">DuoPick <span className="text-accent">AI</span></span>
      </button>
      <div className="flex items-center gap-2">
        <button
          onClick={onCredits}
          aria-label={t("creditsTitle")}
          className={`pressable flex h-8 items-center gap-1 rounded-full px-3 text-sm font-semibold ${n === 0 && !pass ? "bg-destructive/15 text-destructive" : "bg-section"}`}
        >
          <span>{pass ? "♾️" : "⚡"}</span>
          <span>{pass ? t("creditsUnlimited") : (n ?? "–")}</span>
        </button>
        <button onClick={onLocale} aria-label={t("settings")} className="pressable flex h-8 items-center gap-1 rounded-full bg-section px-3 text-sm font-semibold">
          <span>{flagOf(locale.country)}</span>
          <span className="uppercase">{locale.lang}</span>
          <span className="text-hint">·</span>
          <span>{locale.currency}</span>
        </button>
      </div>
    </header>
  );
}
