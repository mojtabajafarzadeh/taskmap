import { isValidDate, todayKeyIn } from "@/lib/dates";
import { withLock } from "@/lib/locks";
import {
  deleteTask,
  getTasksForDate,
  TaskNotFoundError,
  TaskNotOnDateError,
  toggleCompletion,
} from "@/lib/tasks";
import { getOrCreateTelegramUser } from "@/lib/users";
import { answerCallbackQuery } from "./api";
import { sendFreshDashboard } from "./apply";
import {
  buildDashboard,
  buildDeleteConfirm,
  parseCallbackData,
  type RenderView,
} from "./dashboard";
import {
  enqueueCustomDashboard,
  enqueueStoredDashboard,
} from "./notify";
import {
  getDashboardMessage,
  saveDashboardMessage,
  updateDashboardSelection,
} from "./state";
import type {
  TelegramCallbackQuery,
  TelegramMessage,
  TelegramUpdate,
  TelegramUser,
} from "./types";

function userLockKey(userId: number) {
  return `telegram-user:${userId}`;
}

function profileFrom(from: TelegramUser, chatId: number) {
  return {
    id: from.id,
    chatId,
    username: from.username ?? null,
    firstName: from.first_name ?? null,
  };
}

async function safeAnswer(callbackQueryId: string, text?: string) {
  try {
    await answerCallbackQuery(callbackQueryId, text);
  } catch (error) {
    console.warn(
      "[telegram] answerCallbackQuery failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

async function safeSendFresh(
  userId: number,
  chatId: number,
  payload: Awaited<ReturnType<typeof buildDashboard>>,
  selectedDate: string,
  view: "day" | "stats",
) {
  try {
    await sendFreshDashboard(userId, chatId, payload, selectedDate, view);
  } catch (error) {
    console.error(
      "[telegram] sending dashboard failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

/** ذخیرهٔ وضعیت پیام بعد از تغییر دیتابیس: خطای آن نباید باعث تکرار toggle/delete شود. */
async function safeSaveAfterMutation(
  userId: number,
  chatId: number,
  messageId: number,
  date: string,
) {
  try {
    await saveDashboardMessage(userId, chatId, messageId, date, "day");
  } catch (error) {
    console.error(
      "[telegram] saving dashboard state failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

export async function handleTelegramUpdate(update: TelegramUpdate) {
  if (update.callback_query) {
    await handleCallback(update.callback_query);
    return;
  }
  if (update.message) {
    await handleMessage(update.message);
  }
}

async function handleMessage(message: TelegramMessage) {
  const chat = message.chat;
  const from = message.from;
  if (!chat || !from || from.is_bot) return;
  if (chat.type !== "private") return;

  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text.startsWith("/")) return;
  const command = text.split(/\s+/, 1)[0].split("@")[0].toLowerCase();
  if (!["/start", "/today", "/help", "/settings"].includes(command)) return;

  const user = await getOrCreateTelegramUser(profileFrom(from, chat.id));

  await withLock(userLockKey(user.id), async () => {
    const today = todayKeyIn(user.timezone);
    const row = await getDashboardMessage(user.id, chat.id);

    if (command === "/start" || command === "/today") {
      if (row) {
        await updateDashboardSelection(user.id, chat.id, today, "day");
        enqueueStoredDashboard(user.id, chat.id);
      } else {
        const payload = await buildDashboard(user, today, "day");
        await safeSendFresh(user.id, chat.id, payload, today, "day");
      }
      return;
    }

    const view: RenderView = command === "/help" ? "help" : "settings";
    if (row) {
      enqueueCustomDashboard(user.id, chat.id, async (u, r) => {
        const date = isValidDate(r.selectedDate) ? r.selectedDate : todayKeyIn(u.timezone);
        return buildDashboard(u, date, view);
      });
    } else {
      const payload = await buildDashboard(user, today, view);
      await safeSendFresh(user.id, chat.id, payload, today, "day");
    }
  });
}

async function handleCallback(cq: TelegramCallbackQuery) {
  const from = cq.from;
  const message = cq.message;
  if (!from || from.is_bot) {
    await safeAnswer(cq.id);
    return;
  }
  if (!message || !message.chat || message.chat.type !== "private") {
    await safeAnswer(cq.id, "فقط در چت خصوصی");
    return;
  }

  const chatId = message.chat.id;
  const messageId = message.message_id;
  const action = parseCallbackData(cq.data);
  if (!action) {
    await safeAnswer(cq.id, "دکمهٔ نامعتبر");
    return;
  }

  const user = await getOrCreateTelegramUser(profileFrom(from, chatId));

  await withLock(userLockKey(user.id), async () => {
    const today = todayKeyIn(user.timezone);

    switch (action.kind) {
      case "view": {
        const date = action.date === "today" ? today : action.date;
        await saveDashboardMessage(user.id, chatId, messageId, date, "day");
        await safeAnswer(cq.id);
        enqueueStoredDashboard(user.id, chatId);
        return;
      }

      case "stats": {
        const row = await getDashboardMessage(user.id, chatId);
        const date = row && isValidDate(row.selectedDate) ? row.selectedDate : today;
        await saveDashboardMessage(user.id, chatId, messageId, date, "stats");
        await safeAnswer(cq.id);
        enqueueStoredDashboard(user.id, chatId);
        return;
      }

      case "toggle": {
        try {
          await toggleCompletion(user.id, action.taskId, action.date);
          await safeSaveAfterMutation(user.id, chatId, messageId, action.date);
          await safeAnswer(cq.id);
          enqueueStoredDashboard(user.id, chatId);
        } catch (error) {
          if (error instanceof TaskNotFoundError || error instanceof TaskNotOnDateError) {
            await safeSaveAfterMutation(user.id, chatId, messageId, action.date);
            await safeAnswer(
              cq.id,
              error instanceof TaskNotFoundError
                ? "این تسک پیدا نشد"
                : "این تسک در این روز نیست",
            );
            enqueueStoredDashboard(user.id, chatId);
            return;
          }
          throw error;
        }
        return;
      }

      case "askDelete": {
        const tasks = await getTasksForDate(user.id, action.date);
        if (!tasks.some((t) => t.id === action.taskId)) {
          await saveDashboardMessage(user.id, chatId, messageId, action.date, "day");
          await safeAnswer(cq.id, "این تسک در این روز نیست");
          enqueueStoredDashboard(user.id, chatId);
          return;
        }
        await saveDashboardMessage(user.id, chatId, messageId, action.date, "day");
        await safeAnswer(cq.id);
        enqueueCustomDashboard(user.id, chatId, async (u) =>
          buildDeleteConfirm(u, action.taskId, action.date),
        );
        return;
      }

      case "confirmDelete": {
        try {
          await deleteTask(user.id, action.taskId, action.date, action.scope);
          await safeSaveAfterMutation(user.id, chatId, messageId, action.date);
          await safeAnswer(cq.id);
          enqueueStoredDashboard(user.id, chatId);
        } catch (error) {
          if (error instanceof TaskNotFoundError || error instanceof TaskNotOnDateError) {
            await safeSaveAfterMutation(user.id, chatId, messageId, action.date);
            await safeAnswer(cq.id, "این تسک دیگر وجود ندارد");
            enqueueStoredDashboard(user.id, chatId);
            return;
          }
          throw error;
        }
        return;
      }

      case "cancelDelete": {
        await saveDashboardMessage(user.id, chatId, messageId, action.date, "day");
        await safeAnswer(cq.id);
        enqueueStoredDashboard(user.id, chatId);
        return;
      }
    }
  });
}
