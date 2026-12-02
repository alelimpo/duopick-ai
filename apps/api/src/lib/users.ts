import { detectLocale, type LocaleSettings, type TelegramUser } from "@duopick/shared";

export interface UserRow {
  id: number;
  username: string | null;
  first_name: string;
  language_code: string | null;
  lang: string;
  country: string;
  currency: string;
  is_premium: number;
  paid_credits: number;
  pass_expires_at: number | null;
  is_banned: number;
  created_at: number;
  updated_at: number;
  last_seen_at: number;
}

/**
 * Crea l'utente al primo accesso (lingua/paese dedotti da initData + IP Cloudflare)
 * oppure aggiorna i dati anagrafici. Non sovrascrive lang/country scelti dall'utente.
 */
export async function upsertTelegramUser(
  db: D1Database,
  tg: TelegramUser,
  ipCountry?: string | null,
): Promise<UserRow> {
  const loc = detectLocale(tg.language_code, ipCountry);
  const row = await db
    .prepare(
      `INSERT INTO users (id, username, first_name, language_code, lang, country, currency, is_premium)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         first_name = excluded.first_name,
         language_code = excluded.language_code,
         is_premium = excluded.is_premium,
         last_seen_at = unixepoch(),
         updated_at = unixepoch()
       RETURNING *`,
    )
    .bind(tg.id, tg.username ?? null, tg.first_name ?? "", tg.language_code ?? null, loc.lang, loc.country, loc.currency, tg.is_premium ? 1 : 0)
    .first<UserRow>();
  if (!row) throw new Error("upsert user failed");
  return row;
}

export async function updateUserLocale(db: D1Database, userId: number, loc: LocaleSettings): Promise<void> {
  await db
    .prepare(`UPDATE users SET lang = ?2, country = ?3, currency = ?4, updated_at = unixepoch() WHERE id = ?1`)
    .bind(userId, loc.lang, loc.country, loc.currency)
    .run();
}

/** Giorno corrente UTC 'YYYY-MM-DD' (chiave di daily_usage). */
export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
