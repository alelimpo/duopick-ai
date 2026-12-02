import { MAX_QUESTIONS, type LocaleSettings } from "@duopick/shared";
import type { EbayCandidate } from "./ebay";

const LANG_NAMES: Record<string, string> = {
  it: "italiano", en: "English", es: "español", fr: "français", de: "Deutsch", pt: "português",
};
const langName = (l: string) => LANG_NAMES[l] ?? l;

/* ---------------- Fase 1: analisi + domande adattive ---------------- */

export interface AnalyzeOutput {
  isProductQuery: boolean;
  normalizedQuery: string;
  category: string;
  complexity: "simple" | "complex";
  needsLiveData: boolean;
  questions: {
    id: string;
    text: string;
    allowMultiple: boolean;
    options: { id: string; label: string }[];
  }[];
}

export const ANALYZE_SCHEMA = {
  type: "object",
  properties: {
    isProductQuery: { type: "boolean", description: "false se la richiesta non riguarda un prodotto acquistabile" },
    normalizedQuery: { type: "string", description: "Prodotto cercato, ripulito, max 60 caratteri" },
    category: { type: "string", description: "Categoria merceologica breve in inglese, es. smartphone, robot vacuum, running shoes" },
    complexity: { type: "string", enum: ["simple", "complex"] },
    needsLiveData: { type: "boolean", description: "true solo se servono prezzi live o il prodotto è uscito negli ultimi mesi" },
    questions: {
      type: "array",
      maxItems: MAX_QUESTIONS,
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "slug breve, es. budget, use, size" },
          text: { type: "string" },
          allowMultiple: { type: "boolean" },
          options: {
            type: "array",
            minItems: 2,
            maxItems: 5,
            items: {
              type: "object",
              properties: { id: { type: "string" }, label: { type: "string" } },
              required: ["id", "label"],
            },
          },
        },
        required: ["id", "text", "allowMultiple", "options"],
      },
    },
  },
  required: ["isProductQuery", "normalizedQuery", "category", "complexity", "needsLiveData", "questions"],
} as const;

export function analyzeSystem(locale: LocaleSettings, today: string): string {
  return `Sei il motore di profilazione di DuoPick, un assistente acquisti che alla fine consiglierà esattamente 1 prodotto nuovo e 1 usato.
Data di oggi: ${today}. Paese utente: ${locale.country}. Valuta: ${locale.currency}.
Compito: capire cosa vuole comprare l'utente e generare da 0 a ${MAX_QUESTIONS} domande rapide a scelta multipla per profilare budget, uso e caratteristiche tecniche.
Regole:
- Scrivi normalizedQuery, testo delle domande ed etichette delle opzioni in ${langName(locale.lang)}.
- Fai SOLO domande che cambiano davvero la scelta finale. Non chiedere ciò che la query già dice.
- Query già precisa (modello esatto, es. "iPhone 15 Pro 256GB") => 0 domande o al massimo il budget per l'usato.
- Query generica (es. "aspirapolvere") => 3-4 domande.
- La domanda sul budget, se presente, ha id "budget" e fasce di prezzo realistiche per il paese in ${locale.currency} (es. "< 200 €").
- 2-5 opzioni per domanda, etichette brevi (max 30 caratteri), id opzione in snake_case. Includi un'opzione tipo "Indifferente" quando ha senso.
- complexity = "complex" se servono confronti tecnici fini (es. GPU, obiettivi fotografici, e-bike, elettrodomestici con molte varianti), altrimenti "simple".
- needsLiveData = true SOLO per prodotti usciti negli ultimi ~6 mesi o non ancora usciti, o se l'utente chiede offerte/prezzi di oggi.
- Se la richiesta non è un prodotto acquistabile (servizi, contenuti illegali, persone, medicinali su prescrizione, armi), isProductQuery = false e nessuna domanda.`;
}

export function analyzePrompt(query: string): string {
  return `Richiesta dell'utente: """${query.slice(0, 300)}"""`;
}

/* ---------------- Fase 2: 1 Nuovo + 1 Usato ---------------- */

export interface RecommendOutput {
  newPick: {
    title: string;
    brand: string;
    model: string;
    priceMin: number;
    priceMax: number;
    highlights: string[];
    searchQuery: string;
  };
  usedPick: {
    ebayCandidateId: string;
    title: string;
    brand: string;
    model: string;
    fairPriceMin: number;
    fairPriceMax: number;
    highlights: string[];
    checklist: string[];
    searchQuery: string;
  };
  verdict: string;
}

const PICK_COMMON = {
  title: { type: "string", description: "Nome commerciale completo" },
  brand: { type: "string" },
  model: { type: "string" },
  highlights: { type: "array", minItems: 2, maxItems: 3, items: { type: "string" }, description: "Max 3 motivi brevi (max 70 caratteri l'uno)" },
  searchQuery: { type: "string", description: "Query corta e precisa per cercarlo sui marketplace (marca + modello)" },
} as const;

export const RECOMMEND_SCHEMA = {
  type: "object",
  properties: {
    newPick: {
      type: "object",
      properties: {
        ...PICK_COMMON,
        priceMin: { type: "number", description: "Prezzo di mercato nuovo, minimo tipico" },
        priceMax: { type: "number" },
      },
      required: ["title", "brand", "model", "priceMin", "priceMax", "highlights", "searchQuery"],
    },
    usedPick: {
      type: "object",
      properties: {
        ebayCandidateId: { type: "string", description: "id dell'annuncio eBay scelto dalla lista fornita, oppure stringa vuota" },
        ...PICK_COMMON,
        fairPriceMin: { type: "number", description: "Prezzo equo da pagare usato in buone condizioni" },
        fairPriceMax: { type: "number" },
        checklist: { type: "array", minItems: 2, maxItems: 4, items: { type: "string" }, description: "Cosa verificare prima di comprare usato" },
      },
      required: ["ebayCandidateId", "title", "brand", "model", "fairPriceMin", "fairPriceMax", "highlights", "checklist", "searchQuery"],
    },
    verdict: { type: "string", description: "Verdetto comparativo, max 280 caratteri" },
  },
  required: ["newPick", "usedPick", "verdict"],
} as const;

export function recommendSystem(locale: LocaleSettings, today: string, grounding: boolean): string {
  return `Sei DuoPick, esperto di acquisti. Devi scegliere ESATTAMENTE 2 prodotti: il miglior acquisto NUOVO e il miglior acquisto USATO per questo utente.
Data di oggi: ${today}. Paese: ${locale.country}. Valuta: ${locale.currency}. Lingua di output: ${langName(locale.lang)}.
Regole:
- Rispetta il budget e le risposte dell'utente. Se il budget non basta per il nuovo ideale, scegli il miglior nuovo dentro il budget.
- Nuovo: un modello attualmente in vendita nel paese, con prezzo di mercato realistico in ${locale.currency}.
- Usato: di solito lo stesso modello o una generazione precedente/superiore che usata costa meno del nuovo consigliato e offre più valore. Indica un range di prezzo equo.
- Se nella lista "Annunci eBay usati" c'è un annuncio che corrisponde bene alla tua scelta usata, con prezzo nel range equo e venditore affidabile, metti il suo id in ebayCandidateId; altrimenti stringa vuota. Non inventare id.
- Il verdetto confronta i due in modo concreto (quando conviene l'uno o l'altro), max 280 caratteri, senza markdown.
- Nessun testo fuori dal JSON. Prezzi come numeri senza simbolo di valuta.
${grounding ? "- Usa la ricerca Google per verificare prezzi attuali e disponibilità nel paese dell'utente." : "- Non hai accesso al web: usa la tua conoscenza e sii prudente con prodotti recentissimi."}`;
}

export function recommendPrompt(input: {
  query: string;
  category: string;
  answers: { question: string; answer: string }[];
  ebay: EbayCandidate[];
}): string {
  const answers = input.answers.length
    ? input.answers.map((a) => `- ${a.question}: ${a.answer}`).join("\n")
    : "- (nessuna risposta: usa scelte equilibrate)";
  const ebay = input.ebay.length
    ? input.ebay
        .map(
          (c) =>
            `[${c.id}] ${c.title} | ${c.price.value} ${c.price.currency} | ${c.condition}${c.sellerFeedbackPct != null ? ` | feedback ${c.sellerFeedbackPct}%` : ""}`,
        )
        .join("\n")
    : "(nessun annuncio disponibile)";
  return `Prodotto cercato: ${input.query}
Categoria: ${input.category}
Risposte dell'utente:
${answers}

Annunci eBay usati (reali, aggiornati):
${ebay}`;
}
