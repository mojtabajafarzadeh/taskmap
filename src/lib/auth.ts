import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const MAX_INIT_DATA_LENGTH = 16384;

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

/** حالت تلگرام وقتی توکن ربات تنظیم شده باشد؛ وگرنه حالت محلی تک‌کاربره است. */
export function isTelegramMode() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
}

export function getBotToken() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  return token;
}

export function getWebhookSecret() {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
}

function getMaxInitDataAge() {
  const raw = process.env.TELEGRAM_INIT_DATA_MAX_AGE;
  if (raw === undefined || raw === "") return 86400;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 86400;
}

function hashString(value: string) {
  return createHash("sha256").update(value).digest();
}

export function safeEqualString(a: string, b: string) {
  return timingSafeEqual(hashString(a), hashString(b));
}

export function verifyWebhookSecret(header: string | null) {
  const secret = getWebhookSecret();
  if (!secret || !header) return false;
  return safeEqualString(header, secret);
}

/**
 * اعتبارسنجی initData طبق مستندات تلگرام:
 * secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
 * hash = HMAC_SHA256(key=secret_key, data=data_check_string)
 * data_check_string = همهٔ فیلدها به‌جز hash، مرتب‌شده و با \n
 */
export function validateInitData(
  rawInitData: string,
  options: { maxAgeSeconds?: number; now?: Date } = {},
): ValidatedInitData {
  if (
    typeof rawInitData !== "string" ||
    rawInitData.length === 0 ||
    rawInitData.length > MAX_INIT_DATA_LENGTH
  ) {
    throw new InitDataError("init data is missing or too long");
  }

  const params = new URLSearchParams(rawInitData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) {
    throw new InitDataError("hash is missing or invalid");
  }

  const authDateRaw = params.get("auth_date");
  if (!authDateRaw || !/^\d{1,12}$/.test(authDateRaw)) {
    throw new InitDataError("auth_date is missing or invalid");
  }

  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === "hash") continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(getBotToken()).digest();
  const computed = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const computedBuf = Buffer.from(computed, "hex");
  const hashBuf = Buffer.from(hash, "hex");
  if (computedBuf.length !== hashBuf.length || !timingSafeEqual(computedBuf, hashBuf)) {
    throw new InitDataError("signature is invalid");
  }

  const maxAge = options.maxAgeSeconds ?? getMaxInitDataAge();
  const authDate = Number(authDateRaw);
  const nowSec = Math.floor((options.now ?? new Date()).getTime() / 1000);
  if (maxAge > 0 && nowSec - authDate > maxAge) {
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

export function getInitDataFromRequest(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const match = /^tma\s+(.+)$/i.exec(auth.trim());
    if (match) return match[1].trim();
  }
  const header = req.headers.get("x-telegram-init-data");
  return header ? header.trim() : null;
}

export type InitAuthResult = {
  ok: boolean;
  data?: ValidatedInitData;
  reason?: string;
};

export function authenticateInitData(req: Request): InitAuthResult {
  if (!isTelegramMode()) return { ok: false, reason: "telegram mode is off" };
  const raw = getInitDataFromRequest(req);
  if (!raw) return { ok: false, reason: "missing init data" };
  try {
    return { ok: true, data: validateInitData(raw) };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof InitDataError ? error.reason : "invalid init data",
    };
  }
}
