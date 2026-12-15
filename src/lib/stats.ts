import { addDays } from "./dates";

export type Stats = Record<string, { total: number; done: number }>;
export type ActivitySummary = { streak: number; perfect: number; activeDays: number };

/** خلاصهٔ آمار برای رابط و ربات: توالی کامل، روزهای کامل و روزهای فعال (فقط تا امروز) */
export function summarizeStats(stats: Stats, today: string): ActivitySummary {
  let streak = 0;
  let day = today;
  const isPerfect = (d: string) => {
    const s = stats[d];
    return Boolean(s) && s.done === s.total;
  };
  // اگر امروز هنوز کامل نشده، توالی از دیروز حساب می‌شود.
  if (!isPerfect(day)) day = addDays(day, -1);
  while (isPerfect(day)) {
    streak++;
    day = addDays(day, -1);
  }
  const entries = Object.entries(stats).filter(([d]) => d <= today);
  return {
    streak,
    perfect: entries.filter(([, s]) => s.done === s.total).length,
    activeDays: entries.length,
  };
}
