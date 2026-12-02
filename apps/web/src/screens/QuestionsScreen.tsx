import { useState } from "react";
import type { Question } from "@duopick/shared";
import { useI18n } from "../i18n";
import { PrimaryButton, useBackButton } from "../components/NativeButtons";
import { haptic } from "../lib/telegram";

export function QuestionsScreen({ query, questions, onDone, onExit }: {
  query: string;
  questions: Question[];
  onDone: (answers: Record<string, string[]>) => void;
  onExit: () => void;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const q = questions[step]!;
  const selected = answers[q.id] ?? [];
  const last = step === questions.length - 1;

  const advance = (next: Record<string, string[]>) => {
    if (last) onDone(next);
    else setStep((s) => s + 1);
  };
  const back = () => (step === 0 ? onExit() : setStep((s) => s - 1));
  const native = useBackButton(back);

  const pick = (optId: string) => {
    haptic("select");
    if (q.allowMultiple) {
      const set = selected.includes(optId) ? selected.filter((x) => x !== optId) : [...selected, optId];
      setAnswers({ ...answers, [q.id]: set });
    } else {
      const next = { ...answers, [q.id]: [optId] };
      setAnswers(next);
      // selezione singola: avanza automaticamente
      setTimeout(() => advance(next), 180);
    }
  };

  const skip = () => {
    const next = { ...answers, [q.id]: [] };
    setAnswers(next);
    advance(next);
  };

  return (
    <div className="flex flex-col gap-5 px-4 pt-4 pb-28">
      <div>
        <div className="mb-3 flex items-center justify-between text-sm">
          {!native ? (
            <button onClick={back} className="pressable font-medium text-link">‹ {t("back")}</button>
          ) : <span />}
          <span className="text-hint">{t("questionOf", { n: step + 1, total: questions.length })}</span>
        </div>
        <div className="flex gap-1.5">
          {questions.map((_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? "bg-button" : "bg-separator"}`} />
          ))}
        </div>
      </div>

      <div key={q.id} className="animate-fade-up">
        <p className="mb-1 truncate text-sm text-hint">“{query}”</p>
        <h2 className="mb-5 text-2xl leading-snug font-bold">{q.text}</h2>
        <div className="flex flex-col gap-2.5">
          {q.options.map((o) => {
            const on = selected.includes(o.id);
            return (
              <button
                key={o.id}
                onClick={() => pick(o.id)}
                aria-pressed={on}
                className={`pressable flex min-h-14 items-center justify-between rounded-2xl px-4 py-3 text-left text-base font-medium ring-1 transition-colors ${
                  on ? "bg-button/12 ring-2 ring-button" : "bg-section ring-separator"
                }`}
              >
                <span>{o.label}</span>
                {q.allowMultiple && (
                  <span className={`flex h-6 w-6 items-center justify-center rounded-md text-sm ${on ? "bg-button text-button-text" : "ring-1 ring-hint/50"}`}>
                    {on ? "✓" : ""}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button onClick={skip} className="pressable mt-4 w-full py-2 text-sm font-medium text-hint">{t("skip")} →</button>
      </div>

      <PrimaryButton
        visible={Boolean(q.allowMultiple)}
        text={last ? t("seeResults") : t("next")}
        disabled={selected.length === 0}
        onClick={() => advance(answers)}
      />
    </div>
  );
}
