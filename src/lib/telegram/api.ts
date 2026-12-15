import { getBotToken } from "@/lib/auth";
import type { InlineKeyboardMarkup, TelegramSentMessage } from "./types";

const API_BASE = (process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = 8000;

type TelegramResponse<T> = {
  ok?: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
};

export class TelegramApiError extends Error {
  method: string;
  code: number;
  description: string;

  constructor(method: string, code: number, description: string) {
    super(`${method}: ${description}`);
    this.name = "TelegramApiError";
    this.method = method;
    this.code = code;
    this.description = description;
  }
}

export class TelegramRateLimitError extends TelegramApiError {
  retryAfter: number;

  constructor(method: string, description: string, retryAfter: number) {
    super(method, 429, description);
    this.name = "TelegramRateLimitError";
    this.retryAfter = retryAfter;
  }
}

export class TelegramMessageNotModifiedError extends TelegramApiError {
  constructor(method: string, description: string) {
    super(method, 400, description);
    this.name = "TelegramMessageNotModifiedError";
  }
}

export class TelegramMessageGoneError extends TelegramApiError {
  constructor(method: string, description: string) {
    super(method, 400, description);
    this.name = "TelegramMessageGoneError";
  }
}

function mapTelegramError(
  method: string,
  code: number,
  description: string,
  retryAfter?: number,
): TelegramApiError {
  const lower = description.toLowerCase();
  if (code === 429 && typeof retryAfter === "number") {
    return new TelegramRateLimitError(method, description, retryAfter);
  }
  if (lower.includes("message is not modified")) {
    return new TelegramMessageNotModifiedError(method, description);
  }
  if (
    lower.includes("message to edit not found") ||
    lower.includes("message can't be edited") ||
    lower.includes("message_id_invalid")
  ) {
    return new TelegramMessageGoneError(method, description);
  }
  return new TelegramApiError(method, code, description);
}

export function isChatUnavailableError(error: unknown) {
  if (!(error instanceof TelegramApiError)) return false;
  const lower = error.description.toLowerCase();
  return (
    error.code === 403 ||
    lower.includes("blocked by the user") ||
    lower.includes("user is deactivated") ||
    lower.includes("chat not found") ||
    lower.includes("bot was kicked") ||
    lower.includes("bot was blocked")
  );
}

async function callTelegram<T>(method: string, params: Record<string, unknown>): Promise<T> {
  const token = getBotToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as TelegramResponse<T> | null;
    if (!data || data.ok !== true) {
      const code = data?.error_code ?? res.status;
      const description = data?.description ?? `HTTP ${res.status}`;
      throw mapTelegramError(method, code, description, data?.parameters?.retry_after);
    }
    return data.result as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendMessage(
  chatId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramSentMessage> {
  return callTelegram<TelegramSentMessage>("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function editMessageText(
  chatId: number,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
) {
  return callTelegram("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert = false,
) {
  return callTelegram<boolean>("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text: text.slice(0, 200) } : {}),
    ...(showAlert ? { show_alert: true } : {}),
  });
}
