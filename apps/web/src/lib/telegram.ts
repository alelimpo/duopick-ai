import SDK from "@twa-dev/sdk";

/*
 * @twa-dev/sdk è CommonJS: a seconda del bundler l'import default può arrivare
 * come oggetto WebApp o come namespace { default: WebApp }. Normalizziamo,
 * con fallback su window.Telegram.WebApp (caricato dallo stesso pacchetto).
 */
type WebAppT = typeof SDK;
const WebApp: WebAppT =
  (SDK as unknown as { default?: WebAppT }).default?.ready
    ? (SDK as unknown as { default: WebAppT }).default
    : (SDK as WebAppT)?.ready
      ? SDK
      : (window as unknown as { Telegram: { WebApp: WebAppT } }).Telegram.WebApp;

/** true quando l'app gira dentro Telegram (initData presente) */
export const inTelegram = (): boolean => Boolean(WebApp.initData);

export const tg = WebApp;

export function initTelegram() {
  try {
    WebApp.ready();
    WebApp.expand();
    if (WebApp.isVersionAtLeast("7.7")) WebApp.disableVerticalSwipes();
    if (WebApp.isVersionAtLeast("6.1")) {
      WebApp.setHeaderColor("bg_color");
      WebApp.setBackgroundColor("bg_color");
    }
  } catch {
    /* fuori da Telegram: ignora */
  }
  syncColorScheme();
  WebApp.onEvent("themeChanged", syncColorScheme);
}

function syncColorScheme() {
  const dark = inTelegram()
    ? WebApp.colorScheme === "dark"
    : window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", Boolean(dark));
  document.documentElement.classList.toggle("tg", inTelegram());
}

export function haptic(kind: "light" | "medium" | "success" | "error" | "select" = "light") {
  try {
    if (!WebApp.isVersionAtLeast("6.1")) return;
    const h = WebApp.HapticFeedback;
    if (kind === "success" || kind === "error") h.notificationOccurred(kind);
    else if (kind === "select") h.selectionChanged();
    else h.impactOccurred(kind);
  } catch {
    /* noop */
  }
}

export function openLink(url: string) {
  if (inTelegram()) {
    if (/^https:\/\/t\.me\//.test(url)) WebApp.openTelegramLink(url);
    else WebApp.openLink(url, { try_instant_view: false });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** Apre il selettore chat di Telegram con la query inline del bot già compilata */
export function shareInline(query: string): boolean {
  if (!inTelegram() || !WebApp.isVersionAtLeast("6.7")) return false;
  WebApp.switchInlineQuery(query, ["users", "groups", "channels"]);
  return true;
}

export type InvoiceStatus = "paid" | "cancelled" | "failed" | "pending";

export function openInvoice(link: string): Promise<InvoiceStatus> {
  return new Promise((resolve) => {
    if (!inTelegram() || !WebApp.isVersionAtLeast("6.1")) {
      // Dev fuori da Telegram: simula pagamento riuscito
      setTimeout(() => resolve("paid"), 600);
      return;
    }
    WebApp.openInvoice(link, (status) => resolve(status as InvoiceStatus));
  });
}

export function tgLanguageCode(): string | undefined {
  return WebApp.initDataUnsafe?.user?.language_code;
}
