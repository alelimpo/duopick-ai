import { inTelegram, tg } from "./telegram";

const KEY = "duopick.onboarded";

/** true se l'intro va mostrata (primo avvio su questo dispositivo) */
export function shouldShowOnboarding(): boolean {
  try {
    return localStorage.getItem(KEY) !== "1";
  } catch {
    return false;
  }
}

/** Promise<true> se l'intro è già stata vista su un altro dispositivo (Telegram CloudStorage) */
export function seenInCloud(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!inTelegram() || !tg.isVersionAtLeast("6.9")) return resolve(false);
    try {
      tg.CloudStorage.getItem(KEY, (err, value) => resolve(!err && value === "1"));
    } catch {
      resolve(false);
    }
  });
}

export function markOnboardingSeen() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* noop */
  }
  try {
    if (inTelegram() && tg.isVersionAtLeast("6.9")) tg.CloudStorage.setItem(KEY, "1");
  } catch {
    /* noop */
  }
}
