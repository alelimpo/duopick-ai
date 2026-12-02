import type { TelegramUser } from "@duopick/shared";

/**
 * Validazione di Telegram Mini App initData secondo la specifica ufficiale:
 *   secret_key = HMAC_SHA256(key = "WebAppData", data = bot_token)
 *   hash       = hex(HMAC_SHA256(key = secret_key, data = data_check_string))
 * dove data_check_string = coppie "chiave=valore" (escluso `hash`) ordinate
 * alfabeticamente e unite da "\n". Implementata con Web Crypto (gira nei Workers).
 */

export type InitDataErrorCode = "missing" | "missing_hash" | "bad_hash" | "expired" | "bad_user";

export class InitDataError extends Error {
  constructor(public readonly code: InitDataErrorCode) {
    super(`invalid initData: ${code}`);
  }
}

export interface ValidatedInitData {
  user: TelegramUser;
  authDate: number;
  params: URLSearchParams;
}

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function dataCheckString(params: URLSearchParams): string {
  return [...params.entries()]
    .filter(([k]) => k !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

export async function signInitData(params: URLSearchParams, botToken: string): Promise<string> {
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  return toHex(await hmac(secret, dataCheckString(params)));
}

function parseUser(params: URLSearchParams): TelegramUser {
  const raw = params.get("user");
  if (!raw) throw new InitDataError("bad_user");
  let user: unknown;
  try {
    user = JSON.parse(raw);
  } catch {
    throw new InitDataError("bad_user");
  }
  if (!user || typeof user !== "object" || typeof (user as TelegramUser).id !== "number") {
    throw new InitDataError("bad_user");
  }
  return user as TelegramUser;
}

export interface ValidateOptions {
  /** Età massima di auth_date in secondi. 0 = nessun controllo. */
  maxAgeSec: number;
  /** Override di "adesso" (secondi Unix), per i test. */
  now?: number;
}

export async function validateInitData(
  initData: string | null | undefined,
  botToken: string,
  { maxAgeSec, now = Math.floor(Date.now() / 1000) }: ValidateOptions,
): Promise<ValidatedInitData> {
  if (!initData) throw new InitDataError("missing");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) throw new InitDataError("missing_hash");

  const expected = await signInitData(params, botToken);
  if (!timingSafeEqual(expected, hash.toLowerCase())) throw new InitDataError("bad_hash");

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || authDate <= 0) throw new InitDataError("expired");
  if (maxAgeSec > 0 && now - authDate > maxAgeSec) throw new InitDataError("expired");

  return { user: parseUser(params), authDate, params };
}

/** Parsing SENZA verifica firma: usare solo con DEV_BYPASS_AUTH in locale. */
export function parseInitDataUnsafe(initData: string): ValidatedInitData {
  const params = new URLSearchParams(initData);
  return { user: parseUser(params), authDate: Number(params.get("auth_date")) || 0, params };
}
