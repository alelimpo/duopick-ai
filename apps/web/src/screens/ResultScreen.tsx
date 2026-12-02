import type { LocaleSettings, MarketplaceLink, RecommendResponse } from "@duopick/shared";
import { useI18n } from "../i18n";
import { PickCard } from "../components/PickCard";
import { PrimaryButton, useBackButton } from "../components/NativeButtons";
import { openLink, haptic } from "../lib/telegram";

export function ResultScreen({ result, query, locale, sharing, onShare, onNewSearch }: {
  result: RecommendResponse;
  query: string;
  locale: LocaleSettings;
  sharing: boolean;
  onShare: () => void;
  onNewSearch: () => void;
}) {
  const { t } = useI18n();
  useBackButton(onNewSearch);
  const links = dedupe([...result.usedPick.marketplaceLinks, ...result.newPick.marketplaceLinks]) as (MarketplaceLink & { affiliate?: boolean })[];
  const hasAffiliate = links.some((l) => l.affiliate);
  const liveData = (result as RecommendResponse & { liveData?: boolean }).liveData;
  const canEarn = result.credits.shareBonusAvailable;

  return (
    <div className="flex flex-col gap-4 px-4 pt-3 pb-28">
      <div className="animate-fade-up">
        <p className="text-sm text-hint">“{query}”</p>
        {result.cached && <p className="text-xs text-hint">⚡ {t("cachedNote")}</p>}
        {liveData && <p className="text-xs text-hint">🟢 {t("liveData")}</p>}
      </div>

      {/* Rigorosamente due card: 1 Nuovo + 1 Usato */}
      <PickCard pick={result.newPick} locale={locale} />
      <PickCard pick={result.usedPick} locale={locale} delay={90} />

      <section style={{ animationDelay: "180ms" }} className="animate-fade-up rounded-3xl bg-section p-4">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase text-accent">🤖 {t("verdict")}</h3>
        <p className="leading-relaxed">{result.verdict}</p>
      </section>

      {links.length > 0 && (
        <section style={{ animationDelay: "240ms" }} className="animate-fade-up">
          <p className="mb-2 text-xs font-semibold uppercase text-hint">{t("searchLocal")}</p>
          <div className="flex flex-wrap gap-2">
            {links.map((l) => (
              <button
                key={l.url}
                onClick={() => { haptic("light"); openLink(l.url); }}
                className="pressable rounded-full bg-section px-3 py-1.5 text-sm font-medium text-link"
              >
                {l.name} ↗
              </button>
            ))}
          </div>
          {hasAffiliate && <p className="mt-2 text-[11px] leading-snug text-hint">{t("affiliateNote")}</p>}
        </section>
      )}

      <button
        onClick={onShare}
        disabled={sharing}
        className="pressable mt-2 flex h-12 items-center justify-center gap-2 rounded-xl bg-section font-semibold text-link ring-1 ring-separator disabled:opacity-60"
      >
        📤 {canEarn ? t("share") : t("shareDone")}
      </button>

      <PrimaryButton text={t("newSearch")} onClick={onNewSearch} />
    </div>
  );
}

function dedupe(links: MarketplaceLink[]) {
  const seen = new Set<string>();
  return links.filter((l) => !seen.has(l.url) && seen.add(l.url));
}
