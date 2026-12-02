import { useEffect, useState } from "react";

/** Loader con messaggi a rotazione + skeleton delle due card */
export function LoadingScreen({ messages, cards = false }: { messages: string[]; cards?: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (messages.length < 2) return;
    const id = setInterval(() => setI((x) => (x + 1) % messages.length), 1400);
    return () => clearInterval(id);
  }, [messages.length]);
  return (
    <div className="flex flex-col items-center gap-6 px-4 pt-14" aria-live="polite">
      <div className="relative h-16 w-16">
        <span className="absolute inset-0 animate-ping rounded-full bg-button/30" />
        <span className="absolute inset-2 flex items-center justify-center rounded-full bg-button text-2xl">🤖</span>
      </div>
      <p key={i} className="animate-fade-up text-center font-medium text-subtitle">{messages[i]}</p>
      {cards && (
        <div className="grid w-full grid-cols-1 gap-3">
          {[0, 1].map((k) => (
            <div key={k} className="flex gap-3 rounded-3xl bg-section p-4">
              <div className="skeleton h-24 w-24 rounded-2xl" />
              <div className="flex flex-1 flex-col gap-2">
                <div className="skeleton h-4 w-1/3 rounded" />
                <div className="skeleton h-5 w-3/4 rounded" />
                <div className="skeleton h-4 w-1/2 rounded" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
