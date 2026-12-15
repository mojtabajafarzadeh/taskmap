import { addDays, fa, formatFull, isValidDate, rangeFor, todayKeyIn } from "@/lib/dates";
import { getActivitySummary, getTasksForDate, type DayTask } from "@/lib/tasks";
import type { UserRow } from "@/lib/users";
import type { InlineKeyboardButton, InlineKeyboardMarkup } from "./types";
import type { StoredView } from "./state";

export type RenderView = StoredView | "help" | "settings";

export type DashboardPayload = {
  text: string;
  replyMarkup: InlineKeyboardMarkup;
};

const MAX_DASHBOARD_TASKS = 20;
const MAX_BUTTON_TITLE = 36;
const MAX_LINE_TITLE = 120;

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

export function callbackToggle(taskId: number, date: string) {
  return `t:${taskId}:${date}`;
}

export function callbackAskDelete(taskId: number, date: string) {
  return `d:${taskId}:${date}`;
}

export function callbackConfirmDelete(taskId: number, date: string, scope: "today" | "all") {
  return `c:${taskId}:${date}:${scope}`;
}

export function callbackViewDate(date: string) {
  return `v:${date}`;
}

export function callbackViewToday() {
  return "v:today";
}

export function callbackStats() {
  return "s";
}

export function callbackCancelDelete(date: string) {
  return `x:${date}`;
}

export type DashboardAction =
  | { kind: "toggle"; taskId: number; date: string }
  | { kind: "askDelete"; taskId: number; date: string }
  | { kind: "confirmDelete"; taskId: number; date: string; scope: "today" | "all" }
  | { kind: "view"; date: string }
  | { kind: "stats" }
  | { kind: "cancelDelete"; date: string };

function parseId(value: string) {
  if (!/^\d{1,12}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** callback_data حداکثر ۶۴ بایت است؛ فقط شناسه/تاریخ کوتاه و نسخه‌دار */
export function parseCallbackData(data: unknown): DashboardAction | null {
  if (typeof data !== "string" || data.length === 0 || data.length > 64) return null;
  const parts = data.split(":");
  const head = parts[0];

  if (head === "s" && parts.length === 1) return { kind: "stats" };

  if (head === "v" && parts.length === 2) {
    const date = parts[1];
    if (date === "today") return { kind: "view", date: "today" };
    return isValidDate(date) ? { kind: "view", date } : null;
  }

  if (head === "x" && parts.length === 2) {
    const date = parts[1];
    return isValidDate(date) ? { kind: "cancelDelete", date } : null;
  }

  if ((head === "t" || head === "d") && parts.length === 3) {
    const taskId = parseId(parts[1]);
    const date = parts[2];
    if (!taskId || !isValidDate(date)) return null;
    return head === "t"
      ? { kind: "toggle", taskId, date }
      : { kind: "askDelete", taskId, date };
  }

  if (head === "c" && parts.length === 4) {
    const taskId = parseId(parts[1]);
    const date = parts[2];
    const scope = parts[3];
    if (!taskId || !isValidDate(date) || (scope !== "today" && scope !== "all")) return null;
    return { kind: "confirmDelete", taskId, date, scope };
  }

  return null;
}

async function buildDay(user: UserRow, date: string, today: string): Promise<DashboardPayload> {
  const [tasks, activity] = await Promise.all([
    getTasksForDate(user.id, date),
    getActivitySummary(user.id, today),
  ]);
  const { summary } = activity;
  const doneCount = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const visible = tasks.slice(0, MAX_DASHBOARD_TASKS);
  const calendarUrl = webAppUrl({ date });
  const addUrl = webAppUrl({ date, action: "add" });

  const lines: string[] = [];
  lines.push(
    `📅 <b>${escapeHtml(formatFull(date).trim())}</b>${date === today ? " · امروز" : ""}`,
  );
  lines.push(
    `🔥 ${fa(summary.streak)} روز متوالی کامل | ⭐ ${fa(summary.perfect)} روز کامل | 📊 ${fa(summary.activeDays)} روز فعال`,
  );
  if (tasks.length > 0) {
    lines.push(`${fa(doneCount)} از ${fa(tasks.length)} تسک انجام شده (${fa(pct)}٪)`);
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
    if (tasks.length > MAX_DASHBOARD_TASKS) {
      lines.push(
        `… و ${fa(tasks.length - MAX_DASHBOARD_TASKS)} تسک دیگر${
          calendarUrl ? " — برای دیدن همه، Mini App را باز کن." : "."
        }`,
      );
    }
  }

  const rows: InlineKeyboardButton[][] = [];
  for (const task of visible) {
    rows.push([
      {
        text: `${task.done ? "✅" : "⬜"} ${truncate(normalizeTitle(task.title), MAX_BUTTON_TITLE)}`,
        callback_data: callbackToggle(task.id, date),
      },
      { text: "🗑", callback_data: callbackAskDelete(task.id, date) },
    ]);
  }
  if (addUrl) {
    rows.push([{ text: "➕ تسک جدید", web_app: { url: addUrl } }]);
  }

  const { start, end } = rangeFor(today);
  const prev = addDays(date, -1);
  const next = addDays(date, 1);
  const nav: InlineKeyboardButton[] = [];
  if (prev >= start && prev <= end) {
    nav.push({ text: "◀️ روز قبل", callback_data: callbackViewDate(prev) });
  }
  nav.push({ text: "📅 امروز", callback_data: callbackViewToday() });
  if (next >= start && next <= end) {
    nav.push({ text: "روز بعد ▶️", callback_data: callbackViewDate(next) });
  }
  rows.push(nav);

  rows.push([
    { text: "📊 آمار", callback_data: callbackStats() },
    { text: "🔄 به‌روزرسانی", callback_data: callbackViewDate(date) },
  ]);
  if (calendarUrl) {
    rows.push([{ text: "🗓 تقویم و نقشه (Mini App)", web_app: { url: calendarUrl } }]);
  }

  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

async function buildStats(user: UserRow, date: string, today: string): Promise<DashboardPayload> {
  const { summary } = await getActivitySummary(user.id, today);
  const text = [
    "📊 <b>آمار تسک‌مپ</b>",
    `🔥 ${fa(summary.streak)} روز متوالی کامل`,
    `⭐ ${fa(summary.perfect)} روز کامل`,
    `📊 ${fa(summary.activeDays)} روز فعال`,
  ].join("\n");
  const rows: InlineKeyboardButton[][] = [
    [
      { text: "📅 روزها", callback_data: callbackViewDate(date) },
      { text: "🔄 به‌روزرسانی", callback_data: callbackStats() },
    ],
  ];
  const calendarUrl = webAppUrl({ date });
  if (calendarUrl) {
    rows.push([{ text: "🗓 تقویم و نقشه (Mini App)", web_app: { url: calendarUrl } }]);
  }
  return { text, replyMarkup: { inline_keyboard: rows } };
}

function buildHelp(date: string): DashboardPayload {
  const text = [
    "❓ <b>راهنمای تسک‌مپ</b>",
    "• برای تیک زدن یا برگرداندن هر تسک، روی دکمهٔ آن بزن.",
    "• تیک زدن همان «تایید انجام» است.",
    "• با 🗑 تسک را حذف کن؛ حذف در همین پیام تأیید می‌شود.",
    "• برای افزودن تسک، دیدن تقویم و تغییر تنظیمات، Mini App را باز کن.",
    "• «امروز» با منطقهٔ زمانی حساب تو محاسبه می‌شود.",
    "• این پیام با هر دکمه به‌روز می‌شود و پیام جدیدی فرستاده نمی‌شود.",
  ].join("\n");
  const rows: InlineKeyboardButton[][] = [];
  const guideUrl = webAppUrl({ date, action: "guide" });
  if (guideUrl) {
    rows.push([{ text: "📖 راهنمای کامل (Mini App)", web_app: { url: guideUrl } }]);
  }
  const calendarUrl = webAppUrl({ date });
  if (calendarUrl) {
    rows.push([{ text: "🗓 تقویم و نقشه (Mini App)", web_app: { url: calendarUrl } }]);
  }
  rows.push([{ text: "📅 برگشت", callback_data: callbackViewDate(date) }]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

function buildSettings(user: UserRow, date: string): DashboardPayload {
  const text = [
    "⚙️ <b>تنظیمات</b>",
    `🌍 منطقهٔ زمانی: <code>${escapeHtml(user.timezone)}</code>`,
    "وقتی Mini App را باز کنی، منطقهٔ زمانی دستگاه به‌صورت خودکار ثبت می‌شود.",
    "🎨 شدت رنگ نقشه و «حداکثر سبز کامل» در بخش «نمای کلی فعالیت‌ها» در Mini App تنظیم می‌شود.",
    "📅 «امروز» و شروع تسک‌های روزانه با همین منطقهٔ زمانی حساب می‌شود.",
  ].join("\n");
  const rows: InlineKeyboardButton[][] = [];
  const settingsUrl = webAppUrl({ date, action: "settings" });
  if (settingsUrl) {
    rows.push([{ text: "⚙️ باز کردن تنظیمات (Mini App)", web_app: { url: settingsUrl } }]);
  }
  rows.push([{ text: "📅 برگشت", callback_data: callbackViewDate(date) }]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

/** تایید حذف در همان پیام؛ اگر تسک دیگر در آن روز نیست، نمای روز برمی‌گردد */
export async function buildDeleteConfirm(
  user: UserRow,
  taskId: number,
  date: string,
): Promise<DashboardPayload> {
  const today = todayKeyIn(user.timezone);
  const safeDate = isValidDate(date) ? date : today;
  const tasks = await getTasksForDate(user.id, safeDate);
  const task: DayTask | undefined = tasks.find((t) => t.id === taskId);
  if (!task) return buildDay(user, safeDate, today);

  const title = escapeHtml(truncate(normalizeTitle(task.title), MAX_LINE_TITLE));
  const text = [
    `🗑 <b>حذف «${title}»</b>`,
    `📅 ${escapeHtml(formatFull(safeDate).trim())}`,
    "",
    task.type === "daily"
      ? "این تسک هر روز تکرار می‌شود. چطور حذف شود؟"
      : "این تسک فقط مخصوص همین روز است. حذف شود؟",
  ].join("\n");

  const rows: InlineKeyboardButton[][] = [];
  if (task.type === "daily") {
    rows.push([
      {
        text: `فقط برای ${safeDate === today ? "امروز" : "این روز"}`,
        callback_data: callbackConfirmDelete(taskId, safeDate, "today"),
      },
    ]);
    rows.push([
      {
        text: "برای همه روزها (از این روز به بعد)",
        callback_data: callbackConfirmDelete(taskId, safeDate, "all"),
      },
    ]);
  } else {
    rows.push([
      {
        text: "حذف",
        callback_data: callbackConfirmDelete(taskId, safeDate, "today"),
      },
    ]);
  }
  rows.push([{ text: "انصراف", callback_data: callbackCancelDelete(safeDate) }]);

  return { text, replyMarkup: { inline_keyboard: rows } };
}

export async function buildDashboard(
  user: UserRow,
  date: string,
  view: RenderView,
): Promise<DashboardPayload> {
  const today = todayKeyIn(user.timezone);
  const safeDate = isValidDate(date) ? date : today;
  if (view === "stats") return buildStats(user, safeDate, today);
  if (view === "help") return buildHelp(safeDate);
  if (view === "settings") return buildSettings(user, safeDate);
  return buildDay(user, safeDate, today);
}
