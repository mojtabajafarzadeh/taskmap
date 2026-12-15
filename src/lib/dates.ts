export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function toKey(d: Date) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** قرارداد «امروز»: تاریخ میلادیِ محلیِ دستگاه اجراکننده (نه UTC) */
export function todayKey(now = new Date()) {
  return toKey(now);
}

const tzDateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatterIn(timeZone: string) {
  let fmt = tzDateFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    tzDateFormatters.set(timeZone, fmt);
  }
  return fmt;
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    dateFormatterIn(tz).format(0);
    return true;
  } catch {
    return false;
  }
}

/** «امروز» در منطقهٔ زمانی کاربر (IANA)؛ برای ربات چندکاربره */
export function todayKeyIn(timeZone: string, now = new Date()) {
  try {
    const parts = dateFormatterIn(timeZone).formatToParts(now);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // منطقهٔ زمانی نامعتبر: به تاریخ محلی سرور برگرد
  }
  return todayKey(now);
}

export function countDaysInclusive(from: string, to: string) {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

/** شروع تسک روزانه: امروز برای روز گذشته/امروز، خود روز برای تاریخ آینده */
export function dailyStartDate(selectedDate: string, today = todayKey()) {
  return selectedDate < today ? today : selectedDate;
}

export function fromKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

export function addDays(key: string, n: number) {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

/** ایندکس روز هفته با شنبه = ۰ */
export function weekdayIndex(key: string) {
  return (fromKey(key).getDay() + 1) % 7;
}

export const WEEKS = 53;

/** بازهٔ ۵۳ هفته‌ای نقشهٔ فعالیت (هفتهٔ جاری و ۵۲ هفتهٔ قبل) */
export function rangeFor(today: string) {
  const start = addDays(today, -weekdayIndex(today) - (WEEKS - 1) * 7);
  const end = addDays(start, WEEKS * 7 - 1);
  return { start, end };
}

const full = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const month = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { month: "short" });
const monthKey = new Intl.DateTimeFormat("en-US-u-ca-persian", { month: "numeric", year: "numeric" });
const yearKey = new Intl.DateTimeFormat("en-US-u-ca-persian", { year: "numeric" });
// رقم‌های فارسیِ خروجی Intl با calendar فارسی؛ برای مقایسه پایدار به لاتین برگردانده می‌شوند.
const toLatinDigits = (s: string) => s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

export const formatFull = (key: string) => full.format(fromKey(key));
export const formatMonth = (key: string) => month.format(fromKey(key));
export const persianMonthId = (key: string) => monthKey.format(fromKey(key));
export const persianYearId = (key: string) => {
  const yearPart = yearKey.formatToParts(fromKey(key)).find((p) => p.type === "year");
  return yearPart ? toLatinDigits(yearPart.value) : "";
};
export const fa = (n: number, grouping = true) =>
  n.toLocaleString("fa-IR", { useGrouping: grouping });
