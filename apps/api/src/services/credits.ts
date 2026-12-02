/**
 * Consumo e rimborso crediti (la lettura dello stato è in lib/credits.ts).
 * Ordine di consumo: gratuite del giorno (3 + bonus condivisione) -> pass (fair use) -> crediti acquistati.
 * Ogni passo è un UPDATE condizionale atomico su D1: niente race condition fra richieste parallele.
 */
import { FREE_SEARCHES_PER_DAY, SHARE_BONUS_PER_DAY } from "@duopick/shared";
import type { UserRow } from "../lib/users";

export type CreditSource = "free" | "bonus" | "pass" | "paid";

/** Ricerche al giorno incluse nel pass "illimitato" prima del blocco anti-abuso. */
export const PASS_DAILY_FAIR_USE = 50;

export async function consumeCredit(db: D1Database, user: UserRow, day: string, nowSec = Math.floor(Date.now() / 1000)): Promise<CreditSource | null> {
  await db.prepare(`INSERT INTO daily_usage (user_id, day) VALUES (?1, ?2) ON CONFLICT DO NOTHING`).bind(user.id, day).run();

  const free = await db
    .prepare(
      `UPDATE daily_usage SET free_used = free_used + 1
       WHERE user_id = ?1 AND day = ?2 AND free_used < ?3 + bonus_earned
       RETURNING free_used`,
    )
    .bind(user.id, day, FREE_SEARCHES_PER_DAY)
    .first<{ free_used: number }>();
  if (free) return free.free_used > FREE_SEARCHES_PER_DAY ? "bonus" : "free";

  if (user.pass_expires_at && user.pass_expires_at > nowSec) {
    const pass = await db
      .prepare(`UPDATE daily_usage SET pass_used = pass_used + 1 WHERE user_id = ?1 AND day = ?2 AND pass_used < ?3 RETURNING pass_used`)
      .bind(user.id, day, PASS_DAILY_FAIR_USE)
      .first();
    if (pass) return "pass";
  }

  const paid = await db
    .prepare(`UPDATE users SET paid_credits = paid_credits - 1, updated_at = unixepoch() WHERE id = ?1 AND paid_credits > 0 RETURNING paid_credits`)
    .bind(user.id)
    .first();
  if (paid) {
    await db.prepare(`UPDATE daily_usage SET paid_used = paid_used + 1 WHERE user_id = ?1 AND day = ?2`).bind(user.id, day).run();
    return "paid";
  }
  return null;
}

/** Restituisce il credito se la generazione fallisce dopo il consumo. */
export async function refundCredit(db: D1Database, userId: number, day: string, source: CreditSource): Promise<void> {
  switch (source) {
    case "free":
    case "bonus":
      await db.prepare(`UPDATE daily_usage SET free_used = MAX(0, free_used - 1) WHERE user_id = ?1 AND day = ?2`).bind(userId, day).run();
      return;
    case "pass":
      await db.prepare(`UPDATE daily_usage SET pass_used = MAX(0, pass_used - 1) WHERE user_id = ?1 AND day = ?2`).bind(userId, day).run();
      return;
    case "paid":
      await db.batch([
        db.prepare(`UPDATE users SET paid_credits = paid_credits + 1 WHERE id = ?1`).bind(userId),
        db.prepare(`UPDATE daily_usage SET paid_used = MAX(0, paid_used - 1) WHERE user_id = ?1 AND day = ?2`).bind(userId, day),
      ]);
  }
}

/** true se l'utente può fare almeno una ricerca adesso (usato da /analyze-query per non far rispondere a domande inutili). */
export function canSearch(c: { freeRemainingToday: number; paidCredits: number; passExpiresAt: string | null }): boolean {
  return c.freeRemainingToday > 0 || c.paidCredits > 0 || c.passExpiresAt !== null;
}

/**
 * Bonus +1 per condivisione, verificato da Telegram (chosen_inline_result).
 * Idempotente per (utente, ricerca) e limitato a SHARE_BONUS_PER_DAY al giorno.
 * Ritorna true se il bonus è stato accreditato.
 */
export async function grantShareBonus(db: D1Database, userId: number, searchId: string, day: string): Promise<boolean> {
  const owned = await db.prepare(`SELECT 1 AS ok FROM searches WHERE id = ?1 AND user_id = ?2`).bind(searchId, userId).first();
  if (!owned) return false; // si guadagna il bonus solo condividendo i propri risultati

  const share = await db
    .prepare(`INSERT INTO shares (user_id, search_id, day) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING RETURNING id`)
    .bind(userId, searchId, day)
    .first<{ id: number }>();
  if (!share) return false;

  await db.prepare(`INSERT INTO daily_usage (user_id, day) VALUES (?1, ?2) ON CONFLICT DO NOTHING`).bind(userId, day).run();
  const granted = await db
    .prepare(`UPDATE daily_usage SET bonus_earned = bonus_earned + 1 WHERE user_id = ?1 AND day = ?2 AND bonus_earned < ?3 RETURNING bonus_earned`)
    .bind(userId, day, SHARE_BONUS_PER_DAY)
    .first();
  if (!granted) return false;
  await db.prepare(`UPDATE shares SET bonus_granted = 1 WHERE id = ?1`).bind(share.id).run();
  return true;
}
