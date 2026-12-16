import { getInitDataFromRequest, InitDataError, validateInitData } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { todayKeyIn } from "@/lib/dates";
import { errorJson, json } from "@/lib/http";
import { createSession } from "@/lib/telegram/sessions";
import { runTx } from "@/lib/tx";
import { getOrCreateTelegramUserCore, publicUser } from "@/lib/user-core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** تبادل initData معتبر با نشست opaque ۱۲ ساعته؛ توکن فقط در حافظهٔ Mini App می‌ماند. */
export async function POST(req: Request) {
  const config = getConfig();
  if (config.error) return errorJson("پیکربندی سرور کامل نیست", 503);
  if (config.mode !== "telegram") return errorJson("not found", 404);

  const rawInitData = getInitDataFromRequest(req);
  if (!rawInitData) return errorJson("init data is missing", 401);

  let init;
  try {
    init = validateInitData(rawInitData, {
      botToken: config.botToken,
      maxAgeSeconds: config.initDataMaxAge,
    });
  } catch (error) {
    return errorJson(
      error instanceof InitDataError ? error.reason : "invalid init data",
      401,
    );
  }

  if (init.chatType && init.chatType !== "private" && init.chatType !== "sender") {
    return errorJson("فقط در چت خصوصی", 403);
  }

  try {
    const result = runTx(() => {
      const user = getOrCreateTelegramUserCore({
        id: init.user.id,
        chatId: init.user.id,
        username: init.user.username ?? null,
        firstName: init.user.firstName || null,
      });
      const session = createSession(user.id, config.botKey);
      return { user, session };
    });
    return json({
      token: result.session.token,
      expires_at: result.session.expiresAt,
      user: publicUser(result.user),
      today: todayKeyIn(result.user.timezone),
    });
  } catch (error) {
    console.error(
      "[telegram] session exchange failed:",
      error instanceof Error ? error.message : error,
    );
    return errorJson("temporarily unavailable", 503);
  }
}
