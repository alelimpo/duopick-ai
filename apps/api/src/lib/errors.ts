import type { CreditsState } from "@duopick/shared";

export type ApiErrorCode = "unauthorized" | "bad_request" | "no_credits" | "rate_limited" | "not_found" | "upstream_error" | "internal";

/** Errore applicativo: index.ts lo converte in { error, message, credits? } con lo status indicato. */
export class ApiException extends Error {
  constructor(
    public status: 400 | 401 | 402 | 404 | 429 | 500 | 502 | 503,
    public code: ApiErrorCode,
    message: string,
    public credits?: CreditsState,
  ) {
    super(message);
  }
}
