import { useState } from "react";
import { MAX_QUERY_LENGTH } from "@duopick/shared";
import { useI18n } from "../i18n";
import { PrimaryButton } from "../components/NativeButtons";
import { haptic } from "../lib/telegram";

export function SearchScreen({ initial, onSubmit }: { initial: string; onSubmit: (q: string) => void }) {
  const { t, d } = useI18n();
  const [q, setQ] = useState(initial);
  const valid = q.trim().length >= 2;
  const submit = (v = q) => v.trim().length >= 2 && onSubmit(v.trim());

  return (
    <div className="animate-fade-up flex flex-col gap-6 px-4 pt-6 pb-28">
      <div>
        <p className="mb-1 text-sm font-semibold text-accent">{t("tagline")}</p>
        <h1 className="text-3xl leading-tight font-extrabold">{t("searchTitle")}</h1>
        <p className="mt-2 text-subtitle">{t("searchSubtitle")}</p>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="flex items-center gap-2 rounded-2xl bg-section p-2 pl-4 shadow-sm ring-1 ring-separator focus-within:ring-2 focus-within:ring-button"
      >
        <span aria-hidden>🔎</span>
        <input
          autoFocus
          value={q}
          maxLength={MAX_QUERY_LENGTH}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("searchPlaceholder")}
          enterKeyHint="search"
          className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-hint"
        />
      </form>

      <div className="flex gap-3">
        <TwoUp color="bg-new" label={t("bestNew")} icon="✨" />
        <TwoUp color="bg-used" label={t("bestUsed")} icon="♻️" />
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase text-hint">{t("examples")}</p>
        <div className="flex flex-wrap gap-2">
          {d.exampleQueries.map((ex) => (
            <button
              key={ex}
              onClick={() => { haptic("select"); setQ(ex); submit(ex); }}
              className="pressable rounded-full bg-section px-3 py-1.5 text-sm"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      <PrimaryButton text={t("searchCta")} onClick={() => submit()} disabled={!valid} />
    </div>
  );
}

function TwoUp({ color, label, icon }: { color: string; label: string; icon: string }) {
  return (
    <div className="flex flex-1 items-center gap-2 rounded-2xl bg-section p-3">
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${color} text-lg`}>{icon}</span>
      <span className="text-sm font-semibold">{label}</span>
    </div>
  );
}
