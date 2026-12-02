import { useState } from "react";
import { STARS_PRODUCTS, type CreditsState, type ProductId } from "@duopick/shared";
import { Sheet } from "./Sheet";
import { useI18n } from "../i18n";
import { passActive } from "../lib/credits";

const BADGES: Partial<Record<ProductId, "popular" | "best">> = { pack_50: "popular", pass_30d: "best" };

export function CreditsSheet({ open, credits, outOfCredits, onClose, onBuy }: {
  open: boolean;
  credits: CreditsState | null;
  outOfCredits: boolean;
  onClose: () => void;
  onBuy: (id: ProductId) => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState<ProductId | null>(null);
  const pass = credits && passActive(credits);

  return (
    <Sheet open={open} onClose={onClose} title={outOfCredits ? t("noCreditsTitle") : t("creditsTitle")}>
      {outOfCredits && <p className="-mt-2 mb-4 text-sm text-hint">{t("noCreditsText")}</p>}
      {credits && (
        <div className="mb-5 grid grid-cols-2 gap-2">
          <Stat label={t("creditsFree")} value={credits.freeRemainingToday} />
          <Stat label={t("creditsPaid")} value={credits.paidCredits} />
          {pass && (
            <p className="col-span-2 rounded-xl bg-star/15 px-3 py-2 text-sm font-medium">
              ♾️ {t("passUntil", { date: new Date(credits.passExpiresAt!).toLocaleDateString(lang) })}
            </p>
          )}
          <p className="col-span-2 text-xs text-hint">{t("creditsReset")}</p>
        </div>
      )}
      <p className="mb-2 text-xs font-semibold uppercase text-hint">{t("buyTitle")}</p>
      <div className="flex flex-col gap-2">
        {STARS_PRODUCTS.map((p) => {
          const badge = BADGES[p.id];
          return (
            <button
              key={p.id}
              disabled={busy !== null}
              onClick={async () => {
                setBusy(p.id);
                try { await onBuy(p.id); } finally { setBusy(null); }
              }}
              className="pressable relative flex items-center justify-between rounded-2xl bg-bg2 px-4 py-3 text-left disabled:opacity-60"
            >
              <div>
                <p className="font-semibold">{p.passDays ? t("passDays", { n: p.passDays }) : t("pack", { n: p.credits })}</p>
                {p.passDays > 0 && <p className="text-xs text-hint">{t("unlimited")}</p>}
              </div>
              <div className="flex items-center gap-2">
                {badge && (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold uppercase text-accent">{t(badge)}</span>
                )}
                <span className="flex items-center gap-1 rounded-full bg-star px-3 py-1 text-sm font-bold text-black">
                  {busy === p.id ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" /> : "⭐"}
                  {p.stars}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-bg2 px-3 py-2">
      <p className="text-xs text-hint">{label}</p>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );
}
