import { FREE_SEARCHES_PER_DAY, SHARE_BONUS_PER_DAY, type CreditsState } from "@duopick/shared";
import { utcDay, type UserRow } from "./users";

interface DailyUsageRow {
  free_used: number;
  bonus_earned: number;
}

/** Stato crediti in sola lettura (il consumo è gestito dal backend in /recommend). */
export async function getCreditsState(db: D1Database, user: UserRow, now = new Date()): Promise<CreditsState> {
  const usage = await db
    .prepare(`SELECT free_used, bonus_earned FROM daily_usage WHERE user_id = ?1 AND day = ?2`)
    .bind(user.id, utcDay(now))
    .first<DailyUsageRow>();
  const freeUsed = usage?.free_used ?? 0;
  const bonus = usage?.bonus_earned ?? 0;
  const nowSec = Math.floor(now.getTime() / 1000);
  return {
    freeRemainingToday: Math.max(0, FREE_SEARCHES_PER_DAY + bonus - freeUsed),
    shareBonusAvailable: bonus < SHARE_BONUS_PER_DAY,
    paidCredits: user.paid_credits,
    passExpiresAt:
      user.pass_expires_at && user.pass_expires_at > nowSec ? new Date(user.pass_expires_at * 1000).toISOString() : null,
  };
}
