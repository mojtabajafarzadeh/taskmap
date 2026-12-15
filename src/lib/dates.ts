export function toKey(d: Date) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** قرارداد «امروز»: تاریخ میلادیِ محلیِ دستگاه اجراکننده (نه UTC) */
export function todayKey(now = new Date()) {
  return toKey(now);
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
