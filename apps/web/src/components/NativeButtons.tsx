import { useEffect, useRef } from "react";
import { inTelegram, tg, haptic } from "../lib/telegram";

interface PrimaryProps {
  text: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  visible?: boolean;
}

/**
 * CTA principale: dentro Telegram usa il MainButton nativo, fuori un bottone fisso in basso.
 */
export function PrimaryButton({ text, onClick, disabled, loading, visible = true }: PrimaryProps) {
  const cb = useRef(onClick);
  cb.current = onClick;
  const native = inTelegram();

  useEffect(() => {
    if (!native) return;
    const mb = tg.MainButton;
    const handler = () => {
      haptic("medium");
      cb.current();
    };
    mb.onClick(handler);
    return () => {
      mb.offClick(handler);
      mb.hide();
    };
  }, [native]);

  useEffect(() => {
    if (!native) return;
    const mb = tg.MainButton;
    mb.setText(text);
    if (!visible) {
      mb.hide();
      return;
    }
    mb.show();
    if (disabled) mb.disable();
    else mb.enable();
    if (loading) mb.showProgress(false);
    else mb.hideProgress();
  }, [native, text, disabled, loading, visible]);

  if (native || !visible) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 bg-bg2/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
      <button
        className="pressable flex h-12 w-full items-center justify-center rounded-xl bg-button font-semibold text-button-text disabled:opacity-50"
        disabled={disabled || loading}
        onClick={() => {
          haptic("medium");
          onClick();
        }}
      >
        {loading ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : text}
      </button>
    </div>
  );
}

/** BackButton nativo di Telegram; restituisce true se è gestito nativamente */
export function useBackButton(onBack: (() => void) | null) {
  const cb = useRef(onBack);
  cb.current = onBack;
  const native = inTelegram();
  useEffect(() => {
    if (!native) return;
    const bb = tg.BackButton;
    if (!onBack) {
      bb.hide();
      return;
    }
    const handler = () => cb.current?.();
    bb.onClick(handler);
    bb.show();
    return () => {
      bb.offClick(handler);
      bb.hide();
    };
  }, [native, Boolean(onBack)]); // eslint-disable-line react-hooks/exhaustive-deps
  return native;
}
