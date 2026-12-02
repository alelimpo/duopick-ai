import type {
  AnalyzeQueryResponse, ApiError as ApiErrorBody, CreateInvoiceResponse, CreditsState, LocaleSettings,
  MeResponse, ProductId, RecommendResponse, UpdateLocaleRequest,
} from "@duopick/shared";
import { AUTH_SCHEME } from "@duopick/shared";
import { tg } from "./telegram";
import { mockApi } from "./mock";
import { ApiError } from "./errors";

export { ApiError };

const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? "").replace(/\/$/, "");
export const USE_MOCKS = !BASE || import.meta.env.VITE_USE_MOCKS === "true";

/** initData non firmato per sviluppo locale (Worker con DEV_BYPASS_AUTH=1) */
const DEV_INIT_DATA = "user=%7B%22id%22%3A1%2C%22first_name%22%3A%22Dev%22%7D&auth_date=1";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `${AUTH_SCHEME} ${tg.initData || (import.meta.env.DEV ? DEV_INIT_DATA : "")}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new ApiError("network", (e as Error).message);
  }
  if (!res.ok) {
    let err: ApiErrorBody & { credits?: CreditsState } = { error: "http_" + res.status, message: res.statusText };
    try {
      err = (await res.json()) as ApiErrorBody & { credits?: CreditsState };
    } catch {
      /* body non JSON */
    }
    throw new ApiError(err.error, err.message ?? err.error, res.status, err.credits);
  }
  return (await res.json()) as T;
}

const realApi = {
  me: () => request<MeResponse>("GET", "/me"),
  updateLocale: (b: UpdateLocaleRequest) => request<{ locale: LocaleSettings }>("PATCH", "/me/locale", b),
  analyzeQuery: (query: string) => request<AnalyzeQueryResponse>("POST", "/analyze-query", { query }),
  recommend: (searchId: string, answers: Record<string, string[]>) =>
    request<RecommendResponse>("POST", "/recommend", { searchId, answers }),
  createInvoice: (productId: ProductId) => request<CreateInvoiceResponse>("POST", "/payments/invoice", { productId }),
  shareBonus: (searchId: string) => request<{ credits: CreditsState; inlineQuery?: string; bonusAvailable?: boolean }>("POST", "/share-bonus", { searchId }),
};

export type Api = typeof realApi;
export const api: Api = USE_MOCKS ? mockApi : realApi;
