import type { CreditsState } from "@duopick/shared";

export const passActive = (c: CreditsState) => Boolean(c.passExpiresAt && new Date(c.passExpiresAt) > new Date());
export const totalCredits = (c: CreditsState) => c.freeRemainingToday + c.paidCredits;
export const canSearch = (c: CreditsState | null) => !c || passActive(c) || totalCredits(c) > 0;
