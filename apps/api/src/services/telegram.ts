/** Chiamate minime alla Telegram Bot API. */
export class TelegramApiError extends Error {}

export async function tg<T = unknown>(botToken: string, method: string, params: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!j.ok) throw new TelegramApiError(`${method}: ${j.description ?? res.status}`);
  return j.result as T;
}

/** Link che apre la Mini App, con start_param opzionale (A-Za-z0-9_-, max 512). */
export function miniAppLink(botUsername?: string, shortName?: string, startParam?: string): string | null {
  if (!botUsername) return null;
  const base = shortName ? `https://t.me/${botUsername}/${shortName}` : `https://t.me/${botUsername}`;
  if (!startParam) return base;
  return shortName ? `${base}?startapp=${startParam}` : `${base}?start=${startParam}`;
}
