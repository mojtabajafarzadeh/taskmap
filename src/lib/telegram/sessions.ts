import { createHash, randomBytes } from "node:crypto";
import { sqlite } from "@/db/context";
import { nowSql } from "@/lib/time";

const SESSION_TTL_SECONDS = 12 * 60 * 60;

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** ساخت نشست opaque ۱۲ ساعته؛ توکن خام فقط به کلاینت برمی‌گردد و در DB هش می‌شود. */
export function createSession(userId: number, botKey: string) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const now = new Date();
  const createdAt = nowSql(now);
  const expiresAt = nowSql(new Date(now.getTime() + SESSION_TTL_SECONDS * 1000));
  sqlite
    .prepare(
      "INSERT INTO telegram_sessions (token_hash, user_id, bot_key, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)",
    )
    .run(tokenHash, userId, botKey, createdAt, expiresAt);
  // پاک‌سازی نشست‌های منقضی/ابطال‌شدهٔ قدیمی؛ دادهٔ حساب را حذف نمی‌کند.
  sqlite
    .prepare("DELETE FROM telegram_sessions WHERE expires_at < ? OR revoked_at IS NOT NULL")
    .run(createdAt);
  return { token, expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString() };
}

/** شناسهٔ کاربر نشست معتبر همین ربات؛ در غیر این صورت null. */
export function getUserIdBySessionToken(rawToken: string, botKey: string): number | null {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(rawToken)) return null;
  const tokenHash = hashSessionToken(rawToken);
  const row = sqlite
    .prepare(
      `SELECT user_id FROM telegram_sessions
       WHERE token_hash = ? AND bot_key = ? AND revoked_at IS NULL AND expires_at > ?`,
    )
    .get(tokenHash, botKey, nowSql()) as { user_id: number } | undefined;
  return row ? row.user_id : null;
}

export function revokeSession(rawToken: string, botKey: string) {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  sqlite
    .prepare(
      "UPDATE telegram_sessions SET revoked_at = ? WHERE token_hash = ? AND bot_key = ? AND revoked_at IS NULL",
    )
    .run(nowSql(), tokenHash, botKey);
}
