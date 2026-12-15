import { db } from "@/db";
import { taskCompletions, taskExclusions, tasks } from "@/db/schema";
import { and, between, eq, lte, or, isNull, gt } from "drizzle-orm";

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export type DayTask = {
  id: number;
  title: string;
  type: "daily" | "once";
  done: boolean;
};

/** تسک‌های یک روز؛ تسک‌های تکراری به‌صورت خودکار برای هر روز تولید می‌شوند */
export async function getTasksForDate(day: string): Promise<DayTask[]> {
  const [rows, completions, exclusions] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(
        or(
          and(eq(tasks.type, "once"), eq(tasks.startDate, day)),
          and(
            eq(tasks.type, "daily"),
            lte(tasks.startDate, day),
            or(isNull(tasks.endDate), gt(tasks.endDate, day)),
          ),
        ),
      )
      .orderBy(tasks.id),
    db.select().from(taskCompletions).where(eq(taskCompletions.date, day)),
    db.select().from(taskExclusions).where(eq(taskExclusions.date, day)),
  ]);
  const doneSet = new Set(completions.map((c) => c.taskId));
  const excluded = new Set(exclusions.map((c) => c.taskId));
  return rows
    .filter((t) => !excluded.has(t.id))
    .map((t) => ({
      id: t.id,
      title: t.title,
      type: t.type === "daily" ? "daily" : "once",
      done: doneSet.has(t.id),
    }));
}

function addDays(day: string, n: number) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** آمار روزانه (کل / انجام‌شده) برای بازه */
export async function getStats(from: string, to: string) {
  const [allTasks, completions, exclusions] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(
        and(
          lte(tasks.startDate, to),
          or(isNull(tasks.endDate), gt(tasks.endDate, from)),
        ),
      ),
    db.select().from(taskCompletions).where(between(taskCompletions.date, from, to)),
    db.select().from(taskExclusions).where(between(taskExclusions.date, from, to)),
  ]);
  const doneSet = new Set(completions.map((c) => `${c.taskId}|${c.date}`));
  const exSet = new Set(exclusions.map((c) => `${c.taskId}|${c.date}`));

  const result: Record<string, { total: number; done: number }> = {};
  let day = from;
  let guard = 0;
  while (day <= to && guard++ < 800) {
    let total = 0;
    let done = 0;
    for (const t of allTasks) {
      const applies =
        t.type === "once"
          ? t.startDate === day
          : t.startDate <= day && (!t.endDate || t.endDate > day);
      if (!applies || exSet.has(`${t.id}|${day}`)) continue;
      total++;
      if (doneSet.has(`${t.id}|${day}`)) done++;
    }
    if (total > 0) result[day] = { total, done };
    day = addDays(day, 1);
  }
  return result;
}

