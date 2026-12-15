import { authenticateInitData, isTelegramMode } from "./auth";
import { getOrCreateLocalUser, getOrCreateTelegramUser, type UserRow } from "./users";

/**
 * کاربر درخواست را برمی‌گرداند:
 * - حالت محلی (بدون توکن ربات): کاربر محلی، بدون احراز هویت.
 * - حالت تلگرام: initData معتبر الزامی است؛ کاربر بر اساس telegram id تأییدشده پیدا/ساخته می‌شود.
 */
export async function requireUser(req: Request): Promise<UserRow | null> {
  if (!isTelegramMode()) return getOrCreateLocalUser();

  const result = authenticateInitData(req);
  if (!result.ok || !result.data) {
    console.warn("[auth] rejected Mini App request:", result.reason ?? "invalid init data");
    return null;
  }

  const init = result.data;
  if (init.chatType && init.chatType !== "private" && init.chatType !== "sender") {
    console.warn("[auth] rejected non-private Mini App launch:", init.chatType);
    return null;
  }

  return getOrCreateTelegramUser({
    id: init.user.id,
    chatId: init.user.id,
    username: init.user.username ?? null,
    firstName: init.user.firstName || null,
  });
}
