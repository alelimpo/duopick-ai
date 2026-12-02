/** Errore API normalizzato. `code` è il codice macchina del backend (es. "no_credits"). */
import type { CreditsState } from "@duopick/shared";

export class ApiError extends Error {
  constructor(public code: string, message: string, public status = 0, public credits?: CreditsState) {
    super(message);
  }
  get isNoCredits() {
    return this.code === "no_credits" || this.status === 402;
  }
}
