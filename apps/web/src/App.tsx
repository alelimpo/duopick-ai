import { useCallback, useEffect, useState } from "react";
import type { AnalyzeQueryResponse, CreditsState, LocaleSettings, ProductId, RecommendResponse } from "@duopick/shared";
import { I18nProvider } from "./i18n";
import { DICTS } from "./i18n/dict";
import { api, ApiError, USE_MOCKS } from "./lib/api";
import { canSearch } from "./lib/credits";
import { initialLocale, saveLocale } from "./lib/locale";
import { haptic, inTelegram, openInvoice, shareInline, tg } from "./lib/telegram";
import { Header } from "./components/Header";
import { SettingsSheet } from "./components/SettingsSheet";
import { CreditsSheet } from "./components/CreditsSheet";
import { SearchScreen } from "./screens/SearchScreen";
import { LoadingScreen } from "./screens/LoadingScreen";
import { QuestionsScreen } from "./screens/QuestionsScreen";
import { ResultScreen } from "./screens/ResultScreen";
import { OnboardingScreen } from "./screens/OnboardingScreen";
import { markOnboardingSeen, seenInCloud, shouldShowOnboarding } from "./lib/onboarding";

type Screen =
  | { name: "search" }
  | { name: "analyzing" }
  | { name: "questions"; analysis: AnalyzeQueryResponse }
  | { name: "recommending" }
  | { name: "result"; result: RecommendResponse }
  | { name: "error"; message: string; retry: () => void };

export default function App() {
  const [locale, setLocale] = useState<LocaleSettings>(initialLocale);
  const [credits, setCredits] = useState<CreditsState | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: "search" });
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<null | "settings" | "credits" | "paywall">(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [onboarding, setOnboarding] = useState(shouldShowOnboarding);
  const d = DICTS[locale.lang] ?? DICTS.en;

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const me = await api.me();
      setCredits(me.credits);
      // il server è la fonte di verità (paese da IP Cloudflare o scelta salvata)
      setLocale(me.locale);
      saveLocale(me.locale);
    } catch {
      /* offline o backend non raggiungibile: si resta col locale dedotto */
    }
  }, []);

  useEffect(() => {
    refreshMe();
    // riaggiorna i crediti quando l'utente torna nell'app (es. dopo una condivisione)
    // il +1 condivisione è accreditato dal bot su chosen_inline_result, dopo l'invio
    const onVisible = () => document.visibilityState === "visible" && refreshMe();
    document.addEventListener("visibilitychange", onVisible);
    const tgActive = inTelegram() && tg.isVersionAtLeast("8.0");
    if (tgActive) tg.onEvent("activated", refreshMe);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      if (tgActive) tg.offEvent("activated", refreshMe);
    };
  }, [refreshMe]);

  useEffect(() => {
    // intro già vista su un altro dispositivo Telegram: non mostrarla di nuovo
    if (onboarding) seenInCloud().then((seen) => seen && finishOnboarding());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finishOnboarding = () => {
    markOnboardingSeen();
    setOnboarding(false);
  };

  useEffect(() => {
    document.documentElement.lang = locale.lang;
  }, [locale.lang]);

  const handleError = (e: unknown, retry: () => void) => {
    haptic("error");
    if (e instanceof ApiError && e.credits) setCredits(e.credits);
    if (e instanceof ApiError && e.isNoCredits) {
      setScreen({ name: "search" });
      setSheet("paywall");
      return;
    }
    if (e instanceof ApiError && e.message === "not_a_product") {
      setScreen({ name: "search" });
      flash(d.notAProduct);
      return;
    }
    const message =
      e instanceof ApiError && e.status === 429 ? d.rateLimited
      : e instanceof ApiError && e.status === 502 ? d.upstreamError
      : e instanceof Error ? e.message : String(e);
    setScreen({ name: "error", message, retry });
  };

  const recommend = async (searchId: string, answers: Record<string, string[]>) => {
    setScreen({ name: "recommending" });
    try {
      const result = await api.recommend(searchId, answers);
      setCredits(result.credits);
      haptic("success");
      setScreen({ name: "result", result });
    } catch (e) {
      handleError(e, () => recommend(searchId, answers));
    }
  };

  const search = async (q: string) => {
    setQuery(q);
    if (!canSearch(credits)) {
      setSheet("paywall");
      return;
    }
    setScreen({ name: "analyzing" });
    try {
      const analysis = await api.analyzeQuery(q);
      if (analysis.questions.length === 0) await recommend(analysis.searchId, {});
      else setScreen({ name: "questions", analysis });
    } catch (e) {
      handleError(e, () => search(q));
    }
  };

  const saveSettings = async (l: LocaleSettings) => {
    setLocale(l);
    saveLocale(l);
    setSheet(null);
    try {
      const res = await api.updateLocale({ lang: l.lang, country: l.country });
      setLocale(res.locale);
      saveLocale(res.locale);
    } catch {
      /* resta la scelta locale */
    }
  };

  const buy = async (productId: ProductId) => {
    try {
      const { invoiceLink } = await api.createInvoice(productId);
      const status = await openInvoice(invoiceLink);
      if (status === "paid") {
        haptic("success");
        flash(d.paid);
        setSheet(null);
        // l'accredito avviene nel webhook successful_payment: piccolo ritardo prima di rileggere
        setTimeout(refreshMe, inTelegram() ? 1200 : 0);
      } else if (status === "failed") {
        haptic("error");
        flash(d.paymentFailed);
      }
    } catch {
      haptic("error");
      flash(d.paymentFailed);
    }
  };

  const share = async (result: RecommendResponse) => {
    setSharing(true);
    try {
      if (result.credits.shareBonusAvailable) {
        // Bonus richiesto prima di aprire il selettore: switchInlineQuery può chiudere la Mini App
        // registra l'intento; il +1 arriva quando il messaggio viene davvero inviato
        const res = await api.shareBonus(result.searchId).catch(() => null);
        if (res) setCredits(res.credits);
      }
      if (shareInline(`r_${result.searchId}`)) return;
      if (USE_MOCKS) {
        await refreshMe();
        flash(d.shareThanks);
      } else {
        flash(d.shareOutside);
      }
    } finally {
      setSharing(false);
    }
  };

  const home = () => setScreen({ name: "search" });

  if (onboarding)
    return (
      <I18nProvider lang={locale.lang}>
        <OnboardingScreen onDone={finishOnboarding} />
      </I18nProvider>
    );

  return (
    <I18nProvider lang={locale.lang}>
      <div className="mx-auto min-h-screen max-w-lg">
        {USE_MOCKS && import.meta.env.DEV && (
          <div className="bg-star/20 px-4 py-1 text-center text-xs font-medium">{d.devBanner}</div>
        )}
        <Header
          locale={locale}
          credits={credits}
          onHome={home}
          onLocale={() => setSheet("settings")}
          onCredits={() => setSheet("credits")}
        />

        <main>
          {screen.name === "search" && <SearchScreen initial={query} onSubmit={search} />}
          {screen.name === "analyzing" && <LoadingScreen messages={[d.analyzing]} />}
          {screen.name === "questions" && (
            <QuestionsScreen
              query={screen.analysis.normalizedQuery}
              questions={screen.analysis.questions}
              onExit={home}
              onDone={(answers) => recommend(screen.analysis.searchId, answers)}
            />
          )}
          {screen.name === "recommending" && <LoadingScreen messages={d.recommending} cards />}
          {screen.name === "result" && (
            <ResultScreen
              result={screen.result}
              query={query}
              locale={locale}
              sharing={sharing}
              onShare={() => share(screen.result)}
              onNewSearch={() => { setQuery(""); home(); }}
            />
          )}
          {screen.name === "error" && (
            <div className="flex flex-col items-center gap-4 px-6 pt-16 text-center">
              <span className="text-5xl">😵</span>
              <h2 className="text-xl font-bold">{d.error}</h2>
              <p className="text-sm text-hint">{screen.message}</p>
              <div className="flex gap-2">
                <button onClick={home} className="pressable rounded-xl bg-section px-4 py-2 font-semibold">{d.back}</button>
                <button onClick={screen.retry} className="pressable rounded-xl bg-button px-4 py-2 font-semibold text-button-text">{d.retry}</button>
              </div>
            </div>
          )}
        </main>

        <SettingsSheet open={sheet === "settings"} locale={locale} onClose={() => setSheet(null)} onSave={saveSettings} />
        <CreditsSheet
          open={sheet === "credits" || sheet === "paywall"}
          outOfCredits={sheet === "paywall"}
          credits={credits}
          onClose={() => setSheet(null)}
          onBuy={buy}
        />

        {toast && (
          <div className="animate-fade-up fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
            <div className="rounded-full bg-text px-4 py-2 text-sm font-medium text-bg shadow-lg">{toast}</div>
          </div>
        )}
      </div>
    </I18nProvider>
  );
}
