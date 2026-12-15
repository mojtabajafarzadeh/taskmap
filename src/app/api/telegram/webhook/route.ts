import { getWebhookSecret, isTelegramMode, verifyWebhookSecret } from "@/lib/auth";
import { handleTelegramUpdate } from "@/lib/telegram/handler";
import { claimTelegramUpdate, releaseTelegramUpdate } from "@/lib/telegram/state";
import type { TelegramUpdate } from "@/lib/telegram/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!isTelegramMode()) {
    return Response.json({ ok: false }, { status: 404 });
  }
  if (!getWebhookSecret()) {
    return Response.json(
      { ok: false, error: "TELEGRAM_WEBHOOK_SECRET is not configured" },
      { status: 503 },
    );
  }
  const secret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyWebhookSecret(secret)) {
    return Response.json({ ok: false }, { status: 401 });
  }

  const update = (await req.json().catch(() => null)) as TelegramUpdate | null;
  if (!update || typeof update !== "object" || !Number.isSafeInteger(update.update_id)) {
    return Response.json({ ok: false }, { status: 400 });
  }

  // تلگرام در خطا/تایم‌اوت همین Update را دوباره می‌فرستد.
  const claimed = claimTelegramUpdate(update.update_id);
  if (!claimed) return Response.json({ ok: true });

  try {
    await handleTelegramUpdate(update);
    return Response.json({ ok: true });
  } catch (error) {
    releaseTelegramUpdate(update.update_id);
    console.error(
      "[telegram] update failed:",
      error instanceof Error ? error.message : error,
    );
    return Response.json({ ok: false }, { status: 500 });
  }
}
