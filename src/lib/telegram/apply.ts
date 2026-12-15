import {
  editMessageText,
  isChatUnavailableError,
  sendMessage,
  TelegramMessageGoneError,
  TelegramMessageNotModifiedError,
} from "./api";
import type { DashboardPayload } from "./dashboard";
import {
  deleteDashboardMessage,
  getDashboardMessage,
  saveDashboardMessage,
  storedView,
  type StoredView,
} from "./state";

/** ویرایش همان پیام داشبورد؛ اگر پیام رفته باشد، پیام تازه ساخته و جایگزین می‌شود. */
export async function applyDashboardPayload(
  userId: number,
  chatId: number,
  payload: DashboardPayload,
) {
  const row = await getDashboardMessage(userId, chatId);
  if (!row) return;

  try {
    await editMessageText(chatId, row.messageId, payload.text, payload.replyMarkup);
  } catch (error) {
    if (error instanceof TelegramMessageNotModifiedError) return;

    if (error instanceof TelegramMessageGoneError) {
      try {
        const sent = await sendMessage(chatId, payload.text, payload.replyMarkup);
        await saveDashboardMessage(
          userId,
          chatId,
          sent.message_id,
          row.selectedDate,
          storedView(row.view),
        );
        return;
      } catch (sendError) {
        if (isChatUnavailableError(sendError)) {
          await deleteDashboardMessage(userId, chatId);
          return;
        }
        throw sendError;
      }
    }

    if (isChatUnavailableError(error)) {
      await deleteDashboardMessage(userId, chatId);
      return;
    }
    throw error;
  }
}

/** ارسال اولین پیام داشبورد در یک چت (یا وقتی پیام قبلی قابل ویرایش نیست) */
export async function sendFreshDashboard(
  userId: number,
  chatId: number,
  payload: DashboardPayload,
  selectedDate: string,
  view: StoredView,
): Promise<boolean> {
  try {
    const sent = await sendMessage(chatId, payload.text, payload.replyMarkup);
    await saveDashboardMessage(userId, chatId, sent.message_id, selectedDate, view);
    return true;
  } catch (error) {
    if (isChatUnavailableError(error)) {
      await deleteDashboardMessage(userId, chatId);
      return false;
    }
    throw error;
  }
}
