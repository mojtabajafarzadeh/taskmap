import { parseCallbackData } from "./callbacks";
import type { InboxUser } from "./handler";
import { enqueueInbox } from "./inbox";
import { getDashboardByChatId } from "./state";
import type { TelegramCallbackQuery, TelegramMessage, TelegramUpdate } from "./types";

export type TelegramIngestResult = {
  callbackQueryId: string | null;
  callbackText?: string;
};

function answerCallback(callbackQueryId: string, text?: string): TelegramIngestResult {
  return text ? { callbackQueryId, callbackText: text } : { callbackQueryId };
}

function inboxUser(
  from: TelegramCallbackQuery["from"] | TelegramMessage["from"],
): InboxUser {
  return { id: from?.id ?? 0, username: from?.username ?? null, firstName: from?.first_name ?? null };
}

function ingestCallback(
  botKey: string,
  update: TelegramUpdate,
  cq: TelegramCallbackQuery,
): TelegramIngestResult {
  if (!cq.from || cq.from.is_bot) return answerCallback(cq.id);
  const message = cq.message;
  if (!message || !message.chat || message.chat.type !== "private") {
    return answerCallback(cq.id, "فقط در چت خصوصی");
  }
  const action = parseCallbackData(cq.data);
  if (!action) return answerCallback(cq.id, "دکمهٔ نامعتبر");
  const dashboard = getDashboardByChatId(message.chat.id);
  const from = inboxUser(cq.from);
  if (!dashboard) return answerCallback(cq.id, "این پیام قدیمی است؛ /start را بزن");
  if (dashboard.messageId !== message.message_id) {
    if (action.kind === "legacy") {
      enqueueInbox(botKey, update.update_id, dashboard.chatId, "legacy", {
        kind: "legacy",
        chatId: dashboard.chatId,
        messageId: dashboard.messageId ?? message.message_id,
        from,
      });
      return answerCallback(cq.id, "این دکمه قدیمی است؛ راهنما را ببین");
    }
    return answerCallback(cq.id, "این پیام قدیمی است؛ داشبورد تازه را ببین");
  }
  if (action.kind === "legacy") {
    enqueueInbox(botKey, update.update_id, dashboard.chatId, "legacy", {
      kind: "legacy",
      chatId: dashboard.chatId,
      messageId: message.message_id,
      from,
    });
    return answerCallback(cq.id, "این دکمه قدیمی است؛ راهنما را ببین");
  }
  enqueueInbox(botKey, update.update_id, dashboard.chatId, "callback", {
    kind: "callback",
    chatId: dashboard.chatId,
    messageId: message.message_id,
    from,
    action,
  });
  return answerCallback(cq.id);
}

function ingestMessage(
  botKey: string,
  update: TelegramUpdate,
  message: TelegramMessage,
): TelegramIngestResult {
  if (!message.chat || !message.from || message.from.is_bot) return { callbackQueryId: null };
  if (message.chat.type !== "private") return { callbackQueryId: null };
  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text.startsWith("/")) {
    if (!text) return { callbackQueryId: null };
    const dashboard = getDashboardByChatId(message.chat.id);
    if (!dashboard || dashboard.view !== "add_title") return { callbackQueryId: null };
    enqueueInbox(botKey, update.update_id, message.chat.id, "text", {
      kind: "text",
      chatId: message.chat.id,
      messageId: message.message_id,
      from: inboxUser(message.from),
      text,
    });
    return { callbackQueryId: null };
  }
  const command = text.split(/\s+/, 1)[0].split("@")[0].toLowerCase();
  if (!["/start", "/today", "/help", "/settings"].includes(command)) {
    return { callbackQueryId: null };
  }
  enqueueInbox(botKey, update.update_id, message.chat.id, "command", {
    kind: "command",
    command,
    chatId: message.chat.id,
    messageId: message.message_id,
    from: inboxUser(message.from),
  });
  return { callbackQueryId: null };
}

/** یکسان‌سازی Update تلگرام برای Webhook و Long Polling. */
export function ingestTelegramUpdate(
  botKey: string,
  update: TelegramUpdate,
): TelegramIngestResult {
  if (update.callback_query) return ingestCallback(botKey, update, update.callback_query);
  if (update.message) return ingestMessage(botKey, update, update.message);
  return { callbackQueryId: null };
}
