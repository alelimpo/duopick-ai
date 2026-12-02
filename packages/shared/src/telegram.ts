/** Utente Telegram come arriva dentro initData (`user` JSON). */
export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  allows_write_to_pm?: boolean;
  photo_url?: string;
}

/** Header usato dal frontend per autenticarsi: `Authorization: tma <initData raw>`. */
export const AUTH_SCHEME = "tma";
