import { useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { PrimaryButton } from "../components/NativeButtons";
import { haptic } from "../lib/telegram";

/** Intro di 3 schermate, scorrevole, con "Salta" sempre visibile. */
export function OnboardingScreen({ onDone }: { onDone: () => void }) {
  const { t, d } = useI18n();
  const [i, setI] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const slides = d.onboarding;
  const last = i === slides.length - 1;

  const go = (n: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" });
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg2 pt-[var(--tg-content-safe-area-inset-top,0px)]">
      <div className="flex justify-end px-4 py-3">
        <button onClick={() => { haptic("light"); onDone(); }} className="pressable rounded-full px-3 py-1.5 text-sm font-semibold text-hint">
          {t("skip")}
        </button>
      </div>

      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          const n = Math.round(el.scrollLeft / el.clientWidth);
          if (n !== i) { setI(n); haptic("select"); }
        }}
        className="flex flex-1 snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((s, k) => (
          <section key={k} className="flex w-full shrink-0 snap-center flex-col items-center justify-center gap-8 px-8 pb-32 text-center">
            <Art n={k} />
            <div className="max-w-sm">
              <h2 className="text-2xl leading-tight font-extrabold text-balance">{s.title}</h2>
              <p className="mt-3 text-subtitle">{s.text}</p>
            </div>
          </section>
        ))}
      </div>

      <div className="absolute inset-x-0 bottom-24 flex justify-center gap-2" aria-hidden>
        {slides.map((_, k) => (
          <span key={k} className={`h-2 rounded-full transition-all ${k === i ? "w-6 bg-button" : "w-2 bg-hint/40"}`} />
        ))}
      </div>

      <PrimaryButton text={last ? t("start") : t("next")} onClick={() => (last ? onDone() : go(i + 1))} />
    </div>
  );
}

function Tile({ color, icon, label, className = "" }: { color: string; icon: string; label: string; className?: string }) {
  return (
    <div className={`w-32 rounded-3xl bg-section p-3 shadow-lg ring-1 ring-separator ${className}`}>
      <div className={`${color} mb-3 flex h-20 items-center justify-center rounded-2xl text-4xl`}>{icon}</div>
      <div className="mb-1.5 h-2.5 w-3/4 rounded bg-text/15" />
      <div className="h-2.5 w-1/2 rounded bg-text/10" />
      <p className="mt-2 text-xs font-bold uppercase text-hint">{label}</p>
    </div>
  );
}

function Art({ n }: { n: number }) {
  const { t } = useI18n();
  const box = (c: ReactNode) => <div className="relative flex h-56 w-full max-w-xs items-center justify-center">{c}</div>;
  if (n === 0)
    return box(
      <>
        <Tile color="bg-new/90" icon="✨" label={t("bestNew")} className="-rotate-6 mr-2" />
        <Tile color="bg-used/90" icon="♻️" label={t("bestUsed")} className="rotate-6 translate-y-4" />
      </>,
    );
  if (n === 1)
    return box(
      <div className="flex w-56 flex-col gap-2.5">
        {["💶", "🚆", "🎧"].map((e, k) => (
          <div key={e} className={`flex items-center gap-3 rounded-2xl px-4 py-3 shadow-md ring-1 ${k === 1 ? "bg-button/12 ring-2 ring-button" : "bg-section ring-separator"}`}>
            <span className="text-xl">{e}</span>
            <span className="h-2.5 flex-1 rounded bg-text/15" />
            {k === 1 && <span className="flex h-5 w-5 items-center justify-center rounded-md bg-button text-xs text-button-text">✓</span>}
          </div>
        ))}
      </div>,
    );
  return box(
    <div className="flex items-end gap-3">
      {[0, 1, 2].map((k) => (
        <div key={k} className="flex h-24 w-16 items-center justify-center rounded-2xl bg-section text-3xl shadow-md ring-1 ring-separator">⚡</div>
      ))}
      <div className="flex h-28 w-20 flex-col items-center justify-center gap-1 rounded-2xl bg-star text-black shadow-lg">
        <span className="text-3xl">⭐</span>
        <span className="text-sm font-extrabold">+1</span>
      </div>
    </div>,
  );
}
