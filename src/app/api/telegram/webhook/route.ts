import { verifyWebhookSecret } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { errorJson, InvalidJsonError, PayloadTooLargeError, readTextLimited } from "@/lib/http";
import { parseCallbackData } from "@/lib/telegram/callbacks";
import type { InboxUser } from "@/lib/telegram/handler";
import { enqueueInbox } from "@/lib/telegram/inbox";
import { getDashboardByChatId } from "@/lib/telegram/state";
import type { TelegramCallbackQuery, TelegramMessage, TelegramUpdate } from "@/lib/telegram/types";
import { wakeTelegramWorker } from "@/lib/telegram/worker";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_WEBHOOK_BYTES = 256 * 1024;

function webhookAnswer(callbackQueryId: string, text?: string) {
  return new Response(
    JSON.stringify({
      method: "answerCallbackQuery",
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 200) } : {}),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

function inboxUser(from: TelegramCallbackQuery["from"] | TelegramMessage["from"]): InboxUser {
  return {
    id: from?.id ?? 0,
    username: from?.username ?? null,
    firstName: from?.first_name ?? null,
  };
}

function handleCallback(
  botKey: string,
  update: TelegramUpdate,
  cq: TelegramCallbackQuery,
): Response {
  if (!cq.from || cq.from.is_bot) return webhookAnswer(cq.id);
  const message = cq.message;
  if (!message || !message.chat || message.chat.type !== "private") {
    return webhookAnswer(cq.id, "فقط در چت خصوصی");
  }

  const action = parseCallbackData(cq.data);
  if (!action) return webhookAnswer(cq.id, "دکمهٔ نامعتبر");

  const dashboard = getDashboardByChatId(message.chat.id);
  const from = inboxUser(cq.from);

  if (!dashboard) {
    return webhookAnswer(cq.id, "این پیام قدیمی است؛ /start را بزن");
  }
  if (dashboard.messageId !== message.message_id) {
    if (action.kind === "legacy") {
      enqueueInbox(botKey, update.update_id, dashboard.chatId, "legacy", {
        kind: "legacy",
        chatId: dashboard.chatId,
        messageId: dashboard.messageId ?? message.message_id,
        from,
      });
      wakeTelegramWorker();
      return webhookAnswer(cq.id, "این دکمه قدیمی است؛ راهنما را ببین");
    }
    return webhookAnswer(cq.id, "این پیام قدیمی است؛ داشبورد تازه را ببین");
  }

  if (action.kind === "legacy") {
    enqueueInbox(botKey, update.update_id, dashboard.chatId, "legacy", {
      kind: "legacy",
      chatId: dashboard.chatId,
      messageId: message.message_id,
      from,
    });
    wakeTelegramWorker();
    return webhookAnswer(cq.id, "این دکمه قدیمی است؛ راهنما را ببین");
  }

  const inserted = enqueueInbox(botKey, update.update_id, dashboard.chatId, "callback", {
    kind: "callback",
    chatId: dashboard.chatId,
    messageId: message.message_id,
    from,
    action,
  });
  if (inserted) wakeTelegramWorker();
  return webhookAnswer(cq.id);
}

function handleMessage(botKey: string, update: TelegramUpdate, message: TelegramMessage): Response {
  if (!message.chat || !message.from || message.from.is_bot) return Response.json({ ok: true });
  if (message.chat.type !== "private") return Response.json({ ok: true });

  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text.startsWith("/")) return Response.json({ ok: true });
  const command = text.split(/\s+/, 1)[0].split("@")[0].toLowerCase();
  if (!["/start", "/today", "/help", "/settings"].includes(command)) {
    return Response.json({ ok: true });
  }

  const inserted = enqueueInbox(botKey, update.update_id, message.chat.id, "command", {
    kind: "command",
    command,
    chatId: message.chat.id,
    from: inboxUser(message.from),
  });
  if (inserted) wakeTelegramWorker();
  return Response.json({ ok: true });
}

export async function POST(req: Request) {
  const config = getConfig();
  if (config.error) return errorJson("پیکربندی سرور کامل نیست", 503);
  if (config.mode !== "telegram") return errorJson("not found", 404);

  const secret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyWebhookSecret(secret, config.webhookSecret)) {
    return errorJson("unauthorized", 401);
  }

  let raw: string;
  try {
    raw = await readTextLimited(req, MAX_WEBHOOK_BYTES);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return errorJson("payload too large", 413);
    throw error;
  }

  let update: TelegramUpdate | null;
  try {
    update = raw.trim() ? (JSON.parse(raw) as TelegramUpdate) : null;
  } catch (error) {
    if (error instanceof InvalidJsonError) return errorJson("invalid json", 400);
    return errorJson("invalid json", 400);
  }
  if (!update || typeof update !== "object" || !Number.isSafeInteger(update.update_id)) {
    return errorJson("invalid update", 400);
  }

  try {
    if (update.callback_query) {
      return handleCallback(config.botKey, update, update.callback_query);
    }
    if (update.message) {
      return handleMessage(config.botKey, update, update.message);
    }
    return Response.json({ ok: true });
  } catch (error) {
    console.error(
      "[telegram] webhook store failed:",
      error instanceof Error ? error.message : error,
    );
    return errorJson("temporarily unavailable", 500);
  }
}
