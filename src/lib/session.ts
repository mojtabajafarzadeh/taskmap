import { getConfig } from "./config";
import { errorJson } from "./http";
import { getOrCreateLocalUser, getUserById, type UserRow } from "./users";
import { getUserIdBySessionToken } from "./telegram/sessions";

export type ApiAuth = { user: UserRow } | { response: Response };

function bearerToken(req: Request) {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/**
 * احراز هویت API:
 * - حالت محلی: کاربر محلی بدون احراز هویت.
 * - حالت تلگرام: فقط Bearer نشست opaque معتبر؛ initData فقط برای /api/telegram/session.
 * - پیکربندی ناقص: 503، و هرگز بازگشت بی‌صدا به حالت محلی.
 */
export async function requireApiUser(req: Request): Promise<ApiAuth> {
  const config = getConfig();
  if (config.error) {
    return { response: errorJson("پیکربندی سرور کامل نیست", 503) };
  }
  if (config.mode === "local") {
    return { user: await getOrCreateLocalUser() };
  }

  const token = bearerToken(req);
  if (!token) return { response: errorJson("نشست تلگرام نامعتبر است", 401) };
  const userId = getUserIdBySessionToken(token, config.botKey);
  if (!userId) return { response: errorJson("نشست تلگرام منقضی شده است", 401) };
  const user = await getUserById(userId);
  if (!user) return { response: errorJson("نشست تلگرام نامعتبر است", 401) };
  return { user };
}
