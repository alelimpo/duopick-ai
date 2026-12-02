import { useState } from "react";
import type { LocaleSettings, ProductPick } from "@duopick/shared";
import { useI18n } from "../i18n";
import { formatPrice } from "../lib/locale";
import { openLink, haptic } from "../lib/telegram";

/** Campi opzionali aggiunti dal backend (presenti in @duopick/shared più recente) */
type Pick = ProductPick & {
  priceRange?: { min: number; max: number; currency: string };
  checklist?: string[];
};

export function PickCard({ pick, locale, delay = 0 }: { pick: Pick; locale: LocaleSettings; delay?: number }) {
  const { t } = useI18n();
  const [imgOk, setImgOk] = useState(true);
  const isNew = pick.condition === "new";
  const accent = isNew ? "bg-new" : "bg-used";
  const ring = isNew ? "ring-new/40" : "ring-used/40";
  const sourceLabel = pick.source === "ebay" ? "eBay" : pick.url ? hostOf(pick.url) : null;

  return (
    <article
      style={{ animationDelay: `${delay}ms` }}
      className={`animate-fade-up overflow-hidden rounded-3xl bg-section ring-1 ${ring} shadow-sm`}
    >
      <div className={`${accent} flex items-center justify-between px-4 py-2 text-white`}>
        <span className="text-sm font-bold tracking-wide uppercase">{isNew ? `✨ ${t("bestNew")}` : `♻️ ${t("bestUsed")}`}</span>
        {sourceLabel && <span className="text-xs font-medium opacity-90">{sourceLabel}</span>}
      </div>
      <div className="flex gap-4 p-4">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-bg2">
          {pick.imageUrl && imgOk ? (
            <img src={pick.imageUrl} alt="" loading="lazy" onError={() => setImgOk(false)} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-3xl">{isNew ? "📦" : "🏷️"}</div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {pick.brand && <p className="text-xs font-semibold text-hint uppercase">{pick.brand}</p>}
          <h3 className="line-clamp-2 leading-snug font-bold">{pick.title}</h3>
          <div className="mt-1.5 flex items-baseline gap-2">
            {pick.price ? (
              <>
                <span className="text-xl font-extrabold">{formatPrice(pick.price.amount, pick.price.currency, locale)}</span>
                {!pick.priceIsLive && <span className="text-xs text-hint">~ {t("priceEstimate")}</span>}
              </>
            ) : pick.priceRange ? (
              <span className="text-lg font-bold">
                {formatPrice(pick.priceRange.min, pick.priceRange.currency, locale)}–{formatPrice(pick.priceRange.max, pick.priceRange.currency, locale)}
              </span>
            ) : (
              <span className="text-sm text-hint">{t("priceNA")}</span>
            )}
          </div>
        </div>
      </div>
      {pick.highlights.length > 0 && (
        <ul className="flex flex-col gap-1.5 px-4 pb-4 text-sm">
          {pick.highlights.slice(0, 3).map((h) => (
            <li key={h} className="flex gap-2"><span className={isNew ? "text-new" : "text-used"}>●</span><span>{h}</span></li>
          ))}
        </ul>
      )}
      {!isNew && pick.checklist && pick.checklist.length > 0 && (
        <div className="mx-4 mb-4 rounded-2xl bg-bg2 p-3 text-sm">
          <p className="mb-1.5 font-semibold">🔍 {t("checklist")}</p>
          <ul className="flex flex-col gap-1">
            {pick.checklist.map((c) => <li key={c} className="flex gap-2"><span>☐</span><span>{c}</span></li>)}
          </ul>
        </div>
      )}
      {pick.url && (
        <div className="px-4 pb-4">
          <button
            onClick={() => { haptic("light"); openLink(pick.url!); }}
            className={`pressable h-11 w-full rounded-xl ${accent} font-semibold text-white`}
          >
            {t("view")} ↗
          </button>
        </div>
      )}
    </article>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
