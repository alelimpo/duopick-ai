import type { Question } from "@duopick/shared";

/** Stato di una ricerca tra /analyze-query e /recommend (KV SESSIONS, TTL 2h). */
export interface SearchSession {
  searchId: string;
  userId: number;
  query: string;
  normalizedQuery: string;
  category: string;
  complexity: "simple" | "complex";
  needsLiveData: boolean;
  questions: Question[];
  locale: { lang: string; country: string; currency: string };
  createdAt: number;
}

export const SESSION_TTL_SEC = 2 * 3600;
const key = (id: string) => `s:${id}`;

export async function saveSession(kv: KVNamespace, s: SearchSession): Promise<void> {
  await kv.put(key(s.searchId), JSON.stringify(s), { expirationTtl: SESSION_TTL_SEC });
}

export async function loadSession(kv: KVNamespace, id: string): Promise<SearchSession | null> {
  return kv.get<SearchSession>(key(id), "json");
}
