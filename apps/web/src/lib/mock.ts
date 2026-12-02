import {
  COUNTRIES, FREE_SEARCHES_PER_DAY, STARS_PRODUCTS,
  type AnalyzeQueryResponse, type CreateInvoiceResponse, type CreditsState, type LocaleSettings,
  type MeResponse, type ProductId, type ProductPick, type Question, type RecommendResponse, type UpdateLocaleRequest,
} from "@duopick/shared";
import { ApiError } from "./errors";
import { initialLocale } from "./locale";

/** Mock in memoria che rispetta il contratto di @duopick/shared. Attivo se VITE_API_URL è vuoto. */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const state = {
  freeUsed: 0,
  bonus: 0,
  paid: 0,
  passExpiresAt: null as string | null,
  locale: initialLocale(),
  searches: new Map<string, string>(),
};

const credits = (): CreditsState => ({
  freeRemainingToday: Math.max(0, FREE_SEARCHES_PER_DAY + state.bonus - state.freeUsed),
  shareBonusAvailable: state.bonus < 1,
  paidCredits: state.paid,
  passExpiresAt: state.passExpiresAt,
});

const passOn = () => Boolean(state.passExpiresAt && new Date(state.passExpiresAt) > new Date());
const hasCredits = () => passOn() || credits().freeRemainingToday + state.paid > 0;

function spend() {
  if (passOn()) return;
  if (credits().freeRemainingToday > 0) state.freeUsed++;
  else if (state.paid > 0) state.paid--;
  else throw new ApiError("no_credits", "No credits left", 402);
}

function questionsFor(q: string, it: boolean): Question[] {
  // Query già molto specifiche -> 0 domande (va diretto ai risultati)
  if (/\d{2,}\s?(gb|tb|mm)|pro max/i.test(q)) return [];
  return [
    {
      id: "budget",
      text: it ? "Qual è il tuo budget?" : "What's your budget?",
      options: [
        { id: "low", label: it ? "💶 Fino a 100 €" : "💶 Up to €100" },
        { id: "mid", label: "💳 100–300 €" },
        { id: "high", label: "💎 300–600 €" },
        { id: "any", label: it ? "🤷 Non importa" : "🤷 Doesn't matter" },
      ],
    },
    {
      id: "usage",
      allowMultiple: true,
      text: it ? "Come lo userai principalmente?" : "How will you mostly use it?",
      options: [
        { id: "commute", label: it ? "🚆 In viaggio" : "🚆 Commuting" },
        { id: "work", label: it ? "💼 Lavoro / call" : "💼 Work / calls" },
        { id: "sport", label: "🏃 Sport" },
        { id: "home", label: it ? "🏠 A casa" : "🏠 At home" },
      ],
    },
    {
      id: "priority",
      text: it ? "Cosa conta di più?" : "What matters most?",
      options: [
        { id: "quality", label: it ? "🎧 Qualità" : "🎧 Quality" },
        { id: "battery", label: it ? "🔋 Autonomia" : "🔋 Battery life" },
        { id: "comfort", label: "☁️ Comfort" },
      ],
    },
  ];
}

function picks(query: string, l: LocaleSettings): [ProductPick, ProductPick] {
  const q = encodeURIComponent(query);
  const cur = COUNTRIES[l.country].currency;
  return [
    {
      condition: "new",
      title: "Sony WH-1000XM5",
      brand: "Sony",
      model: "WH-1000XM5",
      imageUrl: "https://placehold.co/400x400/2AABEE/ffffff/png?text=NEW",
      price: { amount: 329, currency: cur },
      priceIsLive: true,
      highlights: ["Miglior ANC della categoria", "30 h di autonomia", "Microfoni ottimi per le call"],
      url: `https://www.amazon.it/s?k=${q}`,
      source: "grounding",
      marketplaceLinks: [],
    },
    {
      condition: "used",
      title: "Sony WH-1000XM4 — ottime condizioni",
      brand: "Sony",
      model: "WH-1000XM4",
      imageUrl: "https://placehold.co/400x400/34C759/ffffff/png?text=USED",
      price: { amount: 149, currency: cur },
      priceIsLive: true,
      highlights: ["ANC quasi al livello delle XM5", "Custodia inclusa", "Meno della metà del nuovo"],
      url: `https://www.ebay.it/sch/i.html?_nkw=${q}&LH_ItemCondition=3000`,
      source: "ebay",
      marketplaceLinks: [
        { name: "Subito", url: `https://www.subito.it/annunci-italia/vendita/usato/?q=${q}` },
        { name: "Vinted", url: `https://www.vinted.it/catalog?search_text=${q}` },
        { name: "Wallapop", url: `https://it.wallapop.com/app/search?keywords=${q}` },
      ],
    },
  ];
}

const me = (): MeResponse => ({ user: { id: 1, firstName: "Demo" }, locale: state.locale, credits: credits() });

export const mockApi = {
  async me() {
    await wait(250);
    return me();
  },
  async updateLocale(b: UpdateLocaleRequest) {
    await wait(150);
    const lang = b.lang ?? state.locale.lang;
    const country = b.country ?? state.locale.country;
    state.locale = { lang, country, currency: COUNTRIES[country].currency };
    return { locale: state.locale };
  },
  async analyzeQuery(query: string): Promise<AnalyzeQueryResponse> {
    await wait(900);
    if (!hasCredits()) throw new ApiError("no_credits", "No credits left", 402);
    const searchId = crypto.randomUUID();
    state.searches.set(searchId, query);
    return { searchId, normalizedQuery: query.trim(), questions: questionsFor(query, state.locale.lang === "it") };
  },
  async recommend(searchId: string, _answers: Record<string, string[]>): Promise<RecommendResponse> {
    await wait(2600);
    spend();
    const [newPick, usedPick] = picks(state.searches.get(searchId) ?? "", state.locale);
    return {
      searchId,
      newPick,
      usedPick,
      verdict:
        "Se le usi ogni giorno in treno e vuoi il meglio oggi, le XM5 nuove valgono la spesa. " +
        "Se il budget conta, le XM4 usate danno il 90% dell'esperienza a meno della metà del prezzo.",
      cached: false,
      credits: credits(),
    };
  },
  async createInvoice(productId: ProductId): Promise<CreateInvoiceResponse> {
    await wait(300);
    // Nel mock il pagamento accredita subito (in produzione lo fa il webhook successful_payment)
    const p = STARS_PRODUCTS.find((x) => x.id === productId)!;
    if (p.passDays) state.passExpiresAt = new Date(Date.now() + p.passDays * 864e5).toISOString();
    state.paid += p.credits;
    return { invoiceLink: "mock://invoice" };
  },
  async shareBonus(searchId: string) {
    await wait(300);
    const before = credits();
    // simula chosen_inline_result: il +1 arriva subito dopo
    if (state.bonus < 1) state.bonus++;
    return { credits: before, inlineQuery: `r_${searchId}`, bonusAvailable: before.shareBonusAvailable };
  },
};
