import { addDays, fa, formatFull, isValidDate, rangeFor, todayKeyIn } from "@/lib/dates";
import { getActivitySummaryCore, getTasksForDateCore } from "@/lib/task-core";
import type { UserRow } from "@/lib/users";
import {
  cbAdd,
  cbAddCancel,
  cbAddType,
  cbAskDelete,
  cbCancelDelete,
  cbConfirmDelete,
  cbPageDate,
  cbPageToday,
  cbRefresh,
  cbSettings,
  cbStats,
  cbToggle,
  cbViewDate,
  cbViewToday,
} from "./callbacks";
import {
  dashboardView,
  dateMode,
  parseConfirmData,
  parsePendingData,
  type DashboardRow,
  type DateMode,
  type PendingData,
} from "./state";
import type { InlineKeyboardButton, InlineKeyboardMarkup } from "./types";

export type DashboardPayload = {
  text: string;
  replyMarkup: InlineKeyboardMarkup;
  deleteMessageIds?: number[];
};

export const PAGE_SIZE = 8;
const MAX_BUTTON_TITLE = 36;
const MAX_LINE_TITLE = 120;
const CONFIRM_TTL_SECONDS = 5 * 60;

function normalizeTitle(title: string) {
  return title.replace(/\s+/g, " ").trim();
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function truncate(value: string, max: number) {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return `${chars.slice(0, max - 1).join("")}…`;
}

function webAppUrl(params?: Record<string, string>): string | null {
  const base = process.env.TELEGRAM_WEBAPP_URL?.trim();
  if (!base) return null;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (params) {
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    }
    return url.toString();
  } catch {
    return null;
  }
}

function dayForRow(row: DashboardRow, today: string) {
  if (dateMode(row.dateMode) === "today") return today;
  return isValidDate(row.selectedDate) ? row.selectedDate : today;
}

function backToView(row: DashboardRow, today: string) {
  if (dateMode(row.dateMode) === "today") return cbViewToday(row.viewEpoch);
  return cbViewDate(dayForRow(row, today), row.viewEpoch);
}

function pageCallback(row: DashboardRow, date: string, page: number) {
  if (dateMode(row.dateMode) === "today") return cbPageToday(page, row.viewEpoch);
  return cbPageDate(date, page, row.viewEpoch);
}

function topLinks(row: DashboardRow, date: string): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];
  const calendarUrl = webAppUrl({ date });
  const guideUrl = webAppUrl({ date, action: "guide" });
  if (calendarUrl) rows.push([{ text: "🗓 تقویم و نقشه (Mini App)", web_app: { url: calendarUrl } }]);
  if (guideUrl) rows.push([{ text: "📖 راهنمای کامل (Mini App)", web_app: { url: guideUrl } }]);
  return rows;
}

function pendingDeleteIds(pending: PendingData | null) {
  if (!pending) return [];
  const ids = [...(pending.deleteMessageIds ?? [])];
  if (pending.sourceMessageId) ids.push(pending.sourceMessageId);
  return Array.from(new Set(ids));
}

function buildDay(
  user: UserRow,
  row: DashboardRow,
  today: string,
  notice?: string,
): DashboardPayload {
  const date = dayForRow(row, today);
  const pending = parsePendingData(row.pendingData);
  const deleteMessageIds = pendingDeleteIds(pending);
  const tasks = getTasksForDateCore(user.id, date);
  const pageCount = tasks.length === 0 ? 1 : Math.ceil(tasks.length / PAGE_SIZE);
  const page = tasks.length === 0 ? 0 : Math.max(0, Math.min(row.page, pageCount - 1));
  const visible = tasks.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const doneCount = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  const lines: string[] = [];
  lines.push(
    `📅 <b>${escapeHtml(formatFull(date).trim())}</b>${date === today ? " · امروز" : ""}`,
  );
  if (notice) lines.push(`ℹ️ ${escapeHtml(notice)}`);
  if (tasks.length > 0) {
    lines.push(`${fa(doneCount)} از ${fa(tasks.length)} تسک انجام شده (${fa(pct)}٪)`);
  }
  if (pageCount > 1) {
    lines.push(`📄 صفحهٔ ${fa(page + 1)} از ${fa(pageCount)}`);
  }
  lines.push("");
  if (tasks.length === 0) {
    lines.push("تسکی برای این روز نیست.");
  } else {
    for (const task of visible) {
      const title = truncate(normalizeTitle(task.title), MAX_LINE_TITLE);
      lines.push(
        `${task.done ? "✅" : "⬜"} ${escapeHtml(title)}${task.type === "daily" ? " 🔁" : ""}`,
      );
    }
  }

  const rows: InlineKeyboardButton[][] = [];
  for (const task of visible) {
    rows.push([
      {
        text: "🗑",
        callback_data: cbAskDelete(task.id, date, row.viewEpoch),
      },
      {
        text: `${task.done ? "✅" : "⬜"} ${truncate(normalizeTitle(task.title), MAX_BUTTON_TITLE)}`,
        callback_data: cbToggle(
          task.id,
          date,
          !task.done,
          task.version,
          row.viewEpoch,
        ),
      },
    ]);
  }
  rows.push([{ text: "➕ تسک جدید", callback_data: cbAdd(row.viewEpoch) }]);

  if (pageCount > 1) {
    const pageRow: InlineKeyboardButton[] = [];
    if (page > 0) {
      pageRow.push({ text: "◀️ صفحه قبل", callback_data: pageCallback(row, date, page - 1) });
    }
    if (page < pageCount - 1) {
      pageRow.push({ text: "صفحه بعد ▶️", callback_data: pageCallback(row, date, page + 1) });
    }
    if (pageRow.length > 0) rows.push(pageRow);
  }

  const { start, end } = rangeFor(today);
  const prev = addDays(date, -1);
  const next = addDays(date, 1);
  const nav: InlineKeyboardButton[] = [];
  if (prev >= start && prev <= end) {
    nav.push({ text: "◀️ روز قبل", callback_data: cbViewDate(prev, row.viewEpoch) });
  }
  nav.push({ text: "📅 امروز", callback_data: cbViewToday(row.viewEpoch) });
  if (next >= start && next <= end) {
    nav.push({ text: "روز بعد ▶️", callback_data: cbViewDate(next, row.viewEpoch) });
  }
  rows.push(nav);

  rows.push([
    { text: "📊 آمار", callback_data: cbStats(row.viewEpoch) },
    { text: "🔄 به‌روزرسانی", callback_data: cbRefresh(row.viewEpoch) },
  ]);
  rows.push(...topLinks(row, date));

  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: rows },
    ...(deleteMessageIds.length > 0 ? { deleteMessageIds } : {}),
  };
}

function buildStats(user: UserRow, row: DashboardRow, today: string): DashboardPayload {
  const { summary } = getActivitySummaryCore(user.id, today);
  const date = dayForRow(row, today);
  const text = [
    "📊 <b>آمار تسک‌مپ</b>",
    "در بازهٔ تقویم ۵۳ هفته‌ای، تا امروز:",
    `🔥 ${fa(summary.streak)} روز متوالی کامل`,
    `⭐ ${fa(summary.perfect)} روز کامل`,
    `📊 ${fa(summary.activeDays)} روز فعال`,
  ].join("\n");
  const rows: InlineKeyboardButton[][] = [
    [
      { text: "📅 روزها", callback_data: backToView(row, today) },
      { text: "🔄 به‌روزرسانی", callback_data: cbRefresh(row.viewEpoch) },
    ],
  ];
  rows.push(...topLinks(row, date));
  return { text, replyMarkup: { inline_keyboard: rows } };
}

function buildHelp(row: DashboardRow, today: string): DashboardPayload {
  const text = [
    "❓ <b>راهنمای تسک‌مپ</b>",
    "• برای تیک زدن یا برگرداندن هر تسک، روی دکمهٔ آن بزن.",
    "• تیک زدن همان «تایید انجام» است.",
    "• برای افزودن تسک، روی «➕ تسک جدید» بزن، متن آن را بنویس و «روزانه» یا «فقط امروز» را انتخاب کن.",
    "• با 🗑 تسک را حذف کن؛ حذف در همین پیام و با تایید ۵ دقیقه‌ای انجام می‌شود.",
    "• برای ویرایش عنوان تسک و دیدن تقویم، Mini App را باز کن.",
    "• در هر صفحه ۸ تسک نمایش داده می‌شود؛ دکمه‌های صفحه قبل/بعد در همین پیام هستند.",
    "• «امروز» با منطقهٔ زمانی حساب تو محاسبه می‌شود.",
    "• این پیام با هر دکمه به‌روز می‌شود و پیام جدیدی فرستاده نمی‌شود.",
  ].join("\n");
  const rows: InlineKeyboardButton[][] = [];
  const date = dayForRow(row, today);
  rows.push(...topLinks(row, date));
  rows.push([{ text: "📅 برگشت", callback_data: backToView(row, today) }]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

function buildSettings(
  user: UserRow,
  row: DashboardRow,
  today: string,
): DashboardPayload {
  const date = dayForRow(row, today);
  const text = [
    "⚙️ <b>تنظیمات</b>",
    `🌍 منطقهٔ زمانی حساب: <code>${escapeHtml(user.timezone)}</code>`,
    "برای تغییر صریح منطقهٔ زمانی یا استفاده از منطقهٔ زمانی دستگاه، Mini App را باز کن.",
    "🎨 شدت رنگ نقشه و «حداکثر سبز کامل» در بخش «نمای کلی فعالیت‌ها» در Mini App تنظیم می‌شود.",
    "📅 «امروز» و شروع تسک‌های روزانه با همین منطقهٔ زمانی حساب می‌شوند.",
  ].join("\n");
  const rows: InlineKeyboardButton[][] = [];
  const settingsUrl = webAppUrl({ date, action: "settings" });
  if (settingsUrl) {
    rows.push([{ text: "⚙️ باز کردن تنظیمات (Mini App)", web_app: { url: settingsUrl } }]);
  }
  rows.push(...topLinks(row, date));
  rows.push([{ text: "📅 برگشت", callback_data: backToView(row, today) }]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

function buildConfirm(user: UserRow, row: DashboardRow, today: string): DashboardPayload {
  const confirm = parseConfirmData(row.confirmData);
  if (!confirm || confirm.expiresAt <= Math.floor(Date.now() / 1000)) {
    return buildDay(user, row, today, "تایید حذف منقضی یا نامعتبر شد.");
  }
  const tasks = getTasksForDateCore(user.id, confirm.date);
  const task = tasks.find((t) => t.id === confirm.taskId);
  if (!task) {
    return buildDay(user, { ...row, selectedDate: confirm.date, dateMode: "fixed" }, today, "این تسک دیگر وجود ندارد.");
  }

  const title = escapeHtml(truncate(normalizeTitle(task.title), MAX_LINE_TITLE));
  const text = [
    `🗑 <b>حذف «${title}»</b>`,
    `📅 ${escapeHtml(formatFull(confirm.date).trim())}`,
    "",
    task.type === "daily"
      ? "این تسک هر روز تکرار می‌شود. چطور حذف شود؟"
      : "این تسک فقط مخصوص همین روز است. حذف شود؟",
  ].join("\n");

  const rows: InlineKeyboardButton[][] = [];
  if (task.type === "daily") {
    rows.push([
      {
        text: `فقط برای ${confirm.date === today ? "امروز" : "این روز"}`,
        callback_data: cbConfirmDelete(task.id, confirm.date, "today", row.viewEpoch),
      },
    ]);
    rows.push([
      {
        text: "برای همه روزها (از این روز به بعد)",
        callback_data: cbConfirmDelete(task.id, confirm.date, "all", row.viewEpoch),
      },
    ]);
  } else {
    rows.push([
      {
        text: "حذف",
        callback_data: cbConfirmDelete(task.id, confirm.date, "today", row.viewEpoch),
      },
    ]);
  }
  rows.push([{ text: "انصراف", callback_data: cbCancelDelete(confirm.date, row.viewEpoch) }]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function renderViewOf(row: DashboardRow): ReturnType<typeof dashboardView> {
  return dashboardView(row.view);
}

export function createConfirmData(taskId: number, date: string, scope: "today" | "all") {
  return {
    taskId,
    date,
    scope,
    expiresAt: Math.floor(Date.now() / 1000) + CONFIRM_TTL_SECONDS,
  };
}

function buildAddTitle(row: DashboardRow, today: string): DashboardPayload {
  const pending = parsePendingData(row.pendingData);
  const date = dayForRow(row, today);
  const deleteMessageIds = pendingDeleteIds(pending);
  const lines = [
    "✍️ <b>افزودن تسک</b>",
    `📅 روز: ${escapeHtml(formatFull(date).trim())}`,
    "",
    "متن تسک را در پیام بعدی بنویسید:",
  ];
  if (pending?.notice) lines.push("", `⚠️ ${escapeHtml(pending.notice)}`);
  const rows: InlineKeyboardButton[][] = [
    [{ text: "انصراف", callback_data: cbAddCancel(row.viewEpoch) }],
  ];
  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: rows },
    ...(deleteMessageIds.length > 0 ? { deleteMessageIds } : {}),
  };
}

function buildAddType(row: DashboardRow, today: string): DashboardPayload {
  const pending = parsePendingData(row.pendingData);
  if (!pending?.title) return buildAddTitle(row, today);
  const deleteMessageIds = pendingDeleteIds(pending);
  const date =
    pending.date && isValidDate(pending.date) ? pending.date : dayForRow(row, today);
  const question =
    date === today
      ? "این تسک روزانه باشد یا فقط برای امروز؟"
      : `این تسک روزانه باشد یا فقط برای ${escapeHtml(formatFull(date).trim())}؟`;
  const lines = [
    "📝 <b>تسک جدید</b>",
    `عنوان: «${escapeHtml(pending.title)}»`,
    "",
    question,
  ];
  if (pending.notice) lines.push("", `⚠️ ${escapeHtml(pending.notice)}`);
  const onceLabel = date === today ? "📅 فقط امروز" : "📅 فقط این روز";
  const rows: InlineKeyboardButton[][] = [
    [
      { text: "🔁 روزانه", callback_data: cbAddType("daily", row.viewEpoch) },
      { text: onceLabel, callback_data: cbAddType("once", row.viewEpoch) },
    ],
    [{ text: "انصراف", callback_data: cbAddCancel(row.viewEpoch) }],
  ];
  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: rows },
    ...(deleteMessageIds.length > 0 ? { deleteMessageIds } : {}),
  };
}

export function buildDashboard(user: UserRow, row: DashboardRow): DashboardPayload {
  const today = todayKeyIn(user.timezone);
  const view = dashboardView(row.view);
  let payload: DashboardPayload;
  if (view === "add_title") payload = buildAddTitle(row, today);
  else if (view === "add_type") payload = buildAddType(row, today);
  else if (view === "confirm_delete") payload = buildConfirm(user, row, today);
  else if (view === "stats") payload = buildStats(user, row, today);
  else if (view === "help") payload = buildHelp(row, today);
  else if (view === "settings") payload = buildSettings(user, row, today);
  else payload = buildDay(user, row, today);
  const deleteMessageIds = pendingDeleteIds(parsePendingData(row.pendingData));
  if (deleteMessageIds.length === 0) return payload;
  return { ...payload, deleteMessageIds };
}

export type { DateMode };
