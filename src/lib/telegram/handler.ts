import { getConfig } from "@/lib/config";
import { isValidDate, todayKeyIn } from "@/lib/dates";
import {
  createTaskCore,
  deleteTaskCore,
  getTasksForDateCore,
  InvalidInputError,
  RateLimitedError,
  StorageLimitError,
  toggleToCore,
  TaskNotFoundError,
  TaskNotOnDateError,
} from "@/lib/task-core";
import { getOrCreateTelegramUserCore } from "@/lib/user-core";
import type { CallbackAction } from "./callbacks";
import { createConfirmData } from "./dashboard";
import {
  createDashboardMessage,
  dashboardView,
  dateMode,
  getDashboardMessage,
  parseConfirmData,
  parsePendingData,
  resetDashboardMessage,
  updateDashboard,
  type DashboardRow,
  type PendingData,
} from "./state";

export type InboxUser = {
  id: number;
  username?: string | null;
  firstName?: string | null;
};

export type CommandPayload = {
  kind: "command";
  command: string;
  chatId: number;
  messageId?: number;
  from: InboxUser;
};

export type CallbackPayload = {
  kind: "callback";
  chatId: number;
  messageId: number;
  from: InboxUser;
  action: CallbackAction;
};

export type LegacyPayload = {
  kind: "legacy";
  chatId: number;
  messageId: number;
  from: InboxUser;
};

export type TextPayload = {
  kind: "text";
  chatId: number;
  messageId: number;
  from: InboxUser;
  text: string;
};

export type InboxPayload = CommandPayload | CallbackPayload | TextPayload | LegacyPayload;

function dateForRow(row: DashboardRow, today: string) {
  if (dateMode(row.dateMode) === "today") return today;
  return isValidDate(row.selectedDate) ? row.selectedDate : today;
}

function profileFrom(payload: { chatId: number; from: InboxUser }) {
  return {
    id: payload.from.id,
    chatId: payload.chatId,
    username: payload.from.username ?? null,
    firstName: payload.from.firstName ?? null,
  };
}

function refreshCurrent(row: DashboardRow) {
  updateDashboard(row, {});
}

function viewEpochMatches(row: DashboardRow, expected: number) {
  const epoch = Number.isInteger(expected) && expected >= 0 ? expected : 0;
  return epoch === row.viewEpoch;
}

/** پیام کاربر برای هر دستور پاک می‌شود تا پیام تعاملی داشبورد آخرین پیام چت بماند. */
function commandPendingData(row: DashboardRow | null, messageId?: number): PendingData | null {
  const existing = row ? parsePendingData(row.pendingData) : null;
  const ids = Array.from(
    new Set([
      ...(existing?.deleteMessageIds ?? []),
      ...(existing?.sourceMessageId ? [existing.sourceMessageId] : []),
      ...(typeof messageId === "number" && messageId > 0 ? [messageId] : []),
    ]),
  );
  return ids.length > 0 ? { deleteMessageIds: ids } : null;
}

function handleCommand(payload: CommandPayload) {
  const user = getOrCreateTelegramUserCore(profileFrom(payload));
  const today = todayKeyIn(user.timezone);
  const row = getDashboardMessage(user.id, payload.chatId);

  if (payload.command === "/start") {
    const pendingData = commandPendingData(row, payload.messageId);
    const oldMenuId = row?.messageId ? [row.messageId] : [];
    const uniqueIds = Array.from(
      new Set([...(pendingData?.deleteMessageIds ?? []), ...oldMenuId]),
    );
    const nextPending: PendingData | null =
      uniqueIds.length > 0 ? { deleteMessageIds: uniqueIds } : null;
    if (row) {
      resetDashboardMessage(row, {
        selectedDate: today,
        dateMode: "today",
        pendingData: nextPending,
      });
    } else {
      createDashboardMessage(
        user.id,
        payload.chatId,
        {
          selectedDate: today,
          dateMode: "today",
          view: "day",
          pendingData: nextPending,
        },
        { reactivate: true, resetBackoff: true },
      );
    }
    return;
  }

  const pendingData = commandPendingData(row, payload.messageId);

  if (payload.command === "/today") {
    if (row) {
      updateDashboard(
        row,
        {
          selectedDate: today,
          dateMode: "today",
          view: "day",
          page: 0,
          confirmData: null,
          pendingData,
        },
        { reactivate: true, resetBackoff: true },
      );
    } else {
      createDashboardMessage(
        user.id,
        payload.chatId,
        { selectedDate: today, dateMode: "today", view: "day", pendingData },
        { reactivate: true, resetBackoff: true },
      );
    }
    return;
  }

  const view = payload.command === "/help" ? "help" : "settings";
  if (row) {
    updateDashboard(
      row,
      { view, page: 0, confirmData: null, pendingData },
      { viewChange: true },
    );
  } else {
    createDashboardMessage(
      user.id,
      payload.chatId,
      { selectedDate: today, dateMode: "today", view, pendingData },
      { reactivate: true },
    );
  }
}

function handleLegacy(payload: LegacyPayload) {
  const user = getOrCreateTelegramUserCore(profileFrom(payload));
  const today = todayKeyIn(user.timezone);
  const row = getDashboardMessage(user.id, payload.chatId);
  if (row) {
    updateDashboard(
      row,
      { view: "help", page: 0, confirmData: null, pendingData: null },
      { viewChange: true },
    );
  } else {
    createDashboardMessage(
      user.id,
      payload.chatId,
      { selectedDate: today, dateMode: "today", view: "help" },
      { reactivate: true },
    );
  }
}

function handleText(payload: TextPayload) {
  const user = getOrCreateTelegramUserCore(profileFrom(payload));
  const today = todayKeyIn(user.timezone);
  const row = getDashboardMessage(user.id, payload.chatId);
  if (!row || dashboardView(row.view) !== "add_title") return;

  const title = payload.text.replace(/\s+/g, " ").trim();
  if (!title || title.length > 200) {
    updateDashboard(row, {
      pendingData: {
        notice: "متن تسک باید بین ۱ تا ۲۰۰ کاراکتر باشد.",
        sourceMessageId: payload.messageId,
      },
    });
    return;
  }

  updateDashboard(
    row,
    {
      view: "add_type",
      page: 0,
      confirmData: null,
      pendingData: {
        title,
        date: dateForRow(row, today),
        sourceMessageId: payload.messageId,
      },
    },
    { viewChange: true },
  );
}

function handleCallback(payload: CallbackPayload) {
  const user = getOrCreateTelegramUserCore(profileFrom(payload));
  const today = todayKeyIn(user.timezone);
  const row = getDashboardMessage(user.id, payload.chatId);
  if (!row || row.messageId !== payload.messageId) return;

  const action = payload.action;
  if (action.kind === "legacy") {
    handleLegacy({
      kind: "legacy",
      chatId: payload.chatId,
      messageId: payload.messageId,
      from: payload.from,
    });
    return;
  }

  if (action.kind === "refresh") {
    updateDashboard(row, {}, { resetBackoff: true });
    return;
  }

  if (!viewEpochMatches(row, action.viewEpoch)) {
    // دکمهٔ صفحه/نمای قدیمی اجازهٔ تغییر داده ندارد؛ فقط نمای فعلی تازه می‌شود.
    refreshCurrent(row);
    return;
  }

  if (action.kind === "add") {
    if (dashboardView(row.view) !== "day") {
      refreshCurrent(row);
      return;
    }
    updateDashboard(
      row,
      { view: "add_title", page: 0, confirmData: null, pendingData: null },
      { viewChange: true },
    );
    return;
  }

  if (action.kind === "addCancel") {
    updateDashboard(
      row,
      { view: "day", page: 0, confirmData: null, pendingData: null },
      { viewChange: true },
    );
    return;
  }

  if (action.kind === "addType") {
    if (dashboardView(row.view) !== "add_type") {
      refreshCurrent(row);
      return;
    }
    const pending = parsePendingData(row.pendingData);
    if (!pending?.title) {
      updateDashboard(
        row,
        { view: "add_title", page: 0, confirmData: null, pendingData: null },
        { viewChange: true },
      );
      return;
    }
    const date = pending.date && isValidDate(pending.date) ? pending.date : dateForRow(row, today);
    try {
      createTaskCore(user.id, pending.title, action.taskType, date, user.timezone, {
        enforceCaps: getConfig().mode !== "local",
      });
    } catch (error) {
      if (error instanceof RateLimitedError) {
        updateDashboard(row, {
          pendingData: {
            title: pending.title,
            date,
            notice: "تعداد ساخت تسک در دقیقه زیاد است؛ کمی بعد دوباره تلاش کن.",
          },
        });
        return;
      }
      if (error instanceof StorageLimitError) {
        updateDashboard(row, {
          pendingData: {
            title: pending.title,
            date,
            notice: "سقف تعداد تسک‌های حساب پر شده است.",
          },
        });
        return;
      }
      if (error instanceof InvalidInputError) {
        updateDashboard(
          row,
          {
            view: "add_title",
            page: 0,
            confirmData: null,
            pendingData: { notice: error.message },
          },
          { viewChange: true },
        );
        return;
      }
      throw error;
    }
    const returnToday = action.taskType === "daily" && date < today;
    updateDashboard(
      row,
      {
        view: "day",
        page: 0,
        confirmData: null,
        pendingData: null,
        ...(returnToday ? { selectedDate: today, dateMode: "today" } : {}),
      },
      { viewChange: true, resetBackoff: true },
    );
    return;
  }

  switch (action.kind) {
    case "view": {
      if (action.mode === "today") {
        updateDashboard(
          row,
          { selectedDate: today, dateMode: "today", view: "day", page: 0, confirmData: null },
          { viewChange: true },
        );
      } else {
        updateDashboard(
          row,
          { selectedDate: action.date, dateMode: "fixed", view: "day", page: 0, confirmData: null },
          { viewChange: true },
        );
      }
      return;
    }

    case "page": {
      const date = action.mode === "today" ? today : action.date;
      updateDashboard(
        row,
        {
          selectedDate: date,
          dateMode: action.mode,
          view: "day",
          page: action.page,
          confirmData: null,
        },
        { viewChange: true },
      );
      return;
    }

    case "stats":
    case "help":
    case "settings": {
      updateDashboard(
        row,
        { view: action.kind, page: 0, confirmData: null },
        { viewChange: true },
      );
      return;
    }

    case "cancelDelete": {
      updateDashboard(
        row,
        { view: "day", confirmData: null },
        { viewChange: true },
      );
      return;
    }

    case "askDelete": {
      const tasks = getTasksForDateCore(user.id, action.date);
      if (!tasks.some((t) => t.id === action.taskId)) {
        refreshCurrent(row);
        return;
      }
      updateDashboard(
        row,
        {
          selectedDate: action.date,
          dateMode: "fixed",
          view: "confirm_delete",
          confirmData: createConfirmData(action.taskId, action.date, "today"),
        },
        { viewChange: true },
      );
      return;
    }

    case "toggle": {
      try {
        const result = toggleToCore(
          user.id,
          action.taskId,
          action.date,
          action.targetDone,
          action.eventVersion,
        );
        if (result.stale) {
          refreshCurrent(row);
          return;
        }
        refreshCurrent(row);
      } catch (error) {
        if (error instanceof TaskNotFoundError || error instanceof TaskNotOnDateError) {
          refreshCurrent(row);
          return;
        }
        throw error;
      }
      return;
    }

    case "confirmDelete": {
      const confirm = parseConfirmData(row.confirmData);
      const nowSec = Math.floor(Date.now() / 1000);
      if (
        !confirm ||
        confirm.expiresAt <= nowSec ||
        confirm.taskId !== action.taskId ||
        confirm.date !== action.date
      ) {
        updateDashboard(
          row,
          { view: "day", confirmData: null },
          { viewChange: true },
        );
        return;
      }
      const tasks = getTasksForDateCore(user.id, confirm.date);
      const task = tasks.find((t) => t.id === confirm.taskId);
      if (!task || (task.type !== "daily" && action.scope !== "today")) {
        updateDashboard(
          row,
          { view: "day", confirmData: null },
          { viewChange: true },
        );
        return;
      }
      try {
        deleteTaskCore(user.id, confirm.taskId, confirm.date, action.scope);
      } catch (error) {
        if (error instanceof TaskNotFoundError || error instanceof TaskNotOnDateError) {
          updateDashboard(
            row,
            { view: "day", confirmData: null },
            { viewChange: true },
          );
          return;
        }
        throw error;
      }
      updateDashboard(
        row,
        {
          selectedDate: confirm.date,
          dateMode: "fixed",
          view: "day",
          confirmData: null,
        },
        { viewChange: true },
      );
      return;
    }
  }
}

/** فقط تغییر محلی؛ هیچ HTTP/تلگرام داخل تراکنش worker انجام نمی‌شود. */
export function handleInboxAction(payload: InboxPayload) {
  if (payload.kind === "command") {
    handleCommand(payload);
    return;
  }
  if (payload.kind === "text") {
    handleText(payload);
    return;
  }
  if (payload.kind === "legacy") {
    handleLegacy(payload);
    return;
  }
  handleCallback(payload);
}
