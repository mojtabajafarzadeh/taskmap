import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const MAX_INIT_DATA_LENGTH = 16384;
const MAX_FUTURE_SKEW_SECONDS = 60;

export class InitDataError extends Error {
  reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "InitDataError";
    this.reason = reason;
  }
}

export type TelegramInitUser = {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
};

export type ValidatedInitData = {
  user: TelegramInitUser;
  authDate: number;
  queryId?: string;
  startParam?: string;
  chatType?: string;
  chatInstance?: string;
};

export type ValidateInitDataOptions = {
  botToken: string;
  maxAgeSeconds?: number;
  now?: Date;
};

export function safeEqualString(a: string, b: string) {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

export function verifyWebhookSecret(header: string | null, secret: string) {
  if (!secret || !header) return false;
  return safeEqualString(header, secret);
}

/**
 * اعتبارسنجی initData طبق مستندات تلگرام:
 * secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
 * hash = HMAC_SHA256(key=secret_key, data=data_check_string)
 * data_check_string = همهٔ فیلدها به‌جز hash، مرتب‌شده و با \n
 * کلید تکراری، طول بیش از حد، auth_date قدیمی‌تر از maxAge و بیش از ۶۰ ثانیه
 * جلوتر از ساعت سرور رد می‌شوند.
 */
export function validateInitData(
  rawInitData: string,
  options: ValidateInitDataOptions,
): ValidatedInitData {
  const { botToken, maxAgeSeconds = 300, now = new Date() } = options;
  if (!botToken) throw new InitDataError("bot token is missing");
  if (
    typeof rawInitData !== "string" ||
    rawInitData.length === 0 ||
    rawInitData.length > MAX_INIT_DATA_LENGTH
  ) {
    throw new InitDataError("init data is missing or too long");
  }

  const params = new URLSearchParams(rawInitData);
  const entries = [...params.entries()];
  const keys = new Set<string>();
  for (const [key] of entries) {
    if (keys.has(key)) throw new InitDataError("duplicate init data key");
    keys.add(key);
  }

  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) {
    throw new InitDataError("hash is missing or invalid");
  }

  const authDateRaw = params.get("auth_date");
  if (!authDateRaw || !/^\d{1,12}$/.test(authDateRaw)) {
    throw new InitDataError("auth_date is missing or invalid");
  }

  const pairs: string[] = [];
  for (const [key, value] of entries) {
    if (key === "hash") continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const computedBuf = Buffer.from(computed, "hex");
  const hashBuf = Buffer.from(hash, "hex");
  if (computedBuf.length !== hashBuf.length || !timingSafeEqual(computedBuf, hashBuf)) {
    throw new InitDataError("signature is invalid");
  }

  const authDate = Number(authDateRaw);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (authDate - nowSec > MAX_FUTURE_SKEW_SECONDS) {
    throw new InitDataError("auth_date is too far in the future");
  }
  if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) {
    throw new InitDataError("max age must be positive");
  }
  if (nowSec - authDate > maxAgeSeconds) {
    throw new InitDataError("init data has expired");
  }

  const userRaw = params.get("user");
  if (!userRaw) throw new InitDataError("user is missing");
  let parsed: unknown;
  try {
    parsed = JSON.parse(userRaw);
  } catch {
    throw new InitDataError("user is invalid");
  }
  if (!parsed || typeof parsed !== "object") throw new InitDataError("user is invalid");
  const u = parsed as Record<string, unknown>;
  const id = Number(u.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new InitDataError("user id is invalid");

  return {
    user: {
      id,
      firstName: typeof u.first_name === "string" ? u.first_name : "",
      lastName: typeof u.last_name === "string" ? u.last_name : undefined,
      username: typeof u.username === "string" ? u.username : undefined,
      languageCode: typeof u.language_code === "string" ? u.language_code : undefined,
    },
    authDate,
    queryId: params.get("query_id") ?? undefined,
    startParam: params.get("start_param") ?? undefined,
    chatType: params.get("chat_type") ?? undefined,
    chatInstance: params.get("chat_instance") ?? undefined,
  };
}

export function getInitDataFromHeaders(headers: Record<string, string>) {
  const auth = headers.authorization;
  if (auth) {
    const match = /^tma\s+(.+)$/i.exec(auth.trim());
    if (match) return match[1].trim();
  }
  const header = headers["x-telegram-init-data"];
  return header ? header.trim() : null;
}

export function getInitDataFromRequest(req: Request): string | null {
  return getInitDataFromHeaders(Object.fromEntries(req.headers));
}
