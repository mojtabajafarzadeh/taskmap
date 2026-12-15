import { db } from "@/db";
import { taskCompletions, taskExclusions, tasks } from "@/db/schema";
import { and, between, eq, gt, gte, isNull, lte, or } from "drizzle-orm";
import {
  countDaysInclusive,
  dailyStartDate,
  isValidDate,
  rangeFor,
  todayKeyIn,
} from "./dates";
import { summarizeStats, type Stats } from "./stats";

export const MAX_STATS_DAYS = 800;

export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

export class TaskNotFoundError extends Error {
  constructor() {
    super("task not found");
    this.name = "TaskNotFoundError";
  }
}

export class TaskNotOnDateError extends Error {
  constructor() {
    super("task does not exist on this day");
    this.name = "TaskNotOnDateError";
  }
}

export class RangeTooLongError extends Error {
  constructor() {
    super("stats range is too long");
    this.name = "RangeTooLongError";
  }
}

export type TaskRow = typeof tasks.$inferSelect;

export type DayTask = {
  id: number;
  title: string;
  type: "daily" | "once";
  done: boolean;
};

export function taskAppliesToDate(
  task: Pick<TaskRow, "type" | "startDate" | "endDate">,
  day: string,
) {
  if (task.type === "once") return task.startDate === day;
  return task.startDate <= day && (!task.endDate || task.endDate > day);
}

/** تسک‌های یک روز کاربر؛ تسک‌های تکراری به‌صورت خودکار برای هر روز تولید می‌شوند */
export async function getTasksForDate(userId: number, day: string): Promise<DayTask[]> {
  const rows = db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        or(
          and(eq(tasks.type, "once"), eq(tasks.startDate, day)),
          and(
            eq(tasks.type, "daily"),
            lte(tasks.startDate, day),
            or(isNull(tasks.endDate), gt(tasks.endDate, day)),
          ),
        ),
      ),
    )
    .orderBy(tasks.id)
    .all();
  if (rows.length === 0) return [];

  const completions = db
    .select({ taskId: taskCompletions.taskId })
    .from(taskCompletions)
    .innerJoin(tasks, eq(tasks.id, taskCompletions.taskId))
    .where(and(eq(tasks.userId, userId), eq(taskCompletions.date, day)))
    .all();
  const exclusions = db
    .select({ taskId: taskExclusions.taskId })
    .from(taskExclusions)
    .innerJoin(tasks, eq(tasks.id, taskExclusions.taskId))
    .where(and(eq(tasks.userId, userId), eq(taskExclusions.date, day)))
    .all();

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

/** آمار روزانه (کل / انجام‌شده) برای بازه؛ بازهٔ بیش از ۸۰۰ روز رد می‌شود */
export async function getStats(userId: number, from: string, to: string): Promise<Stats> {
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    throw new InvalidInputError("بازه نامعتبر است");
  }
  const days = countDaysInclusive(from, to);
  if (days <= 0 || days > MAX_STATS_DAYS) throw new RangeTooLongError();

  const allTasks = db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        lte(tasks.startDate, to),
        or(isNull(tasks.endDate), gt(tasks.endDate, from)),
      ),
    )
    .all();
  const completions = db
    .select({ taskId: taskCompletions.taskId, date: taskCompletions.date })
    .from(taskCompletions)
    .innerJoin(tasks, eq(tasks.id, taskCompletions.taskId))
    .where(
      and(
        eq(tasks.userId, userId),
        between(taskCompletions.date, from, to),
      ),
    )
    .all();
  const exclusions = db
    .select({ taskId: taskExclusions.taskId, date: taskExclusions.date })
    .from(taskExclusions)
    .innerJoin(tasks, eq(tasks.id, taskExclusions.taskId))
    .where(
      and(
        eq(tasks.userId, userId),
        between(taskExclusions.date, from, to),
      ),
    )
    .all();

  const doneSet = new Set(completions.map((c) => `${c.taskId}|${c.date}`));
  const exSet = new Set(exclusions.map((c) => `${c.taskId}|${c.date}`));

  const result: Stats = {};
  let day = from;
  let guard = 0;
  while (day <= to && guard++ <= MAX_STATS_DAYS) {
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
    const d = new Date(day + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 1);
    day = d.toISOString().slice(0, 10);
  }
  return result;
}

export async function getActivitySummary(userId: number, today: string) {
  const { start, end } = rangeFor(today);
  const stats = await getStats(userId, start, end);
  return { stats, summary: summarizeStats(stats, today) };
}

/** ساخت تسک برای کاربر؛ «امروز» با منطقهٔ زمانی ذخیره‌شدهٔ کاربر حساب می‌شود */
export async function createTask(
  userId: number,
  rawTitle: string,
  rawType: unknown,
  date: unknown,
  timezone: string,
): Promise<TaskRow> {
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  const type = rawType === "daily" ? "daily" : "once";
  if (!title || title.length > 200) throw new InvalidInputError("عنوان تسک نامعتبر است");
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");
  const today = todayKeyIn(timezone);
  const startDate = type === "daily" ? dailyStartDate(date, today) : date;
  const row = db
    .insert(tasks)
    .values({ userId, title, type, startDate })
    .returning()
    .get();
  if (!row) throw new Error("failed to create task");
  return row;
}

/** تیک زدن/برگرداندن یک تسک در یک روز (تایید = انجام‌شدن) */
export async function toggleCompletion(
  userId: number,
  taskId: number,
  date: string,
): Promise<{ done: boolean }> {
  return db.transaction((tx) => {
    const task = tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .get();
    if (!task) throw new TaskNotFoundError();
    if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
    const excluded = tx
      .select()
      .from(taskExclusions)
      .where(and(eq(taskExclusions.taskId, taskId), eq(taskExclusions.date, date)))
      .get();
    if (excluded) throw new TaskNotOnDateError();
    const existing = tx
      .select()
      .from(taskCompletions)
      .where(and(eq(taskCompletions.taskId, taskId), eq(taskCompletions.date, date)))
      .get();
    if (existing) {
      tx.delete(taskCompletions)
        .where(and(eq(taskCompletions.taskId, taskId), eq(taskCompletions.date, date)))
        .run();
      return { done: false };
    }
    tx.insert(taskCompletions).values({ taskId, date }).onConflictDoNothing().run();
    return { done: true };
  });
}

/** تغییر وضعیت انجام‌شده برای یک روز */
export async function setCompletion(
  userId: number,
  taskId: number,
  date: string,
  done: boolean,
) {
  db.transaction((tx) => {
    const task = tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .get();
    if (!task) throw new TaskNotFoundError();
    if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
    const excluded = tx
      .select()
      .from(taskExclusions)
      .where(and(eq(taskExclusions.taskId, taskId), eq(taskExclusions.date, date)))
      .get();
    if (excluded) throw new TaskNotOnDateError();
    if (done) {
      tx.insert(taskCompletions).values({ taskId, date }).onConflictDoNothing().run();
    } else {
      tx.delete(taskCompletions)
        .where(and(eq(taskCompletions.taskId, taskId), eq(taskCompletions.date, date)))
        .run();
    }
  });
}

/**
 * حذف تسک:
 * - once: تسک فقط برای تاریخ خودش حذف می‌شود.
 * - daily + today: فقط همان روز حذف می‌شود (exclusion).
 * - daily + all: از آن روز به بعد متوقف می‌شود؛ اگر سری قبلاً زودتر تمام شده،
 *   دوباره زنده نمی‌شود و پایان قبلی حفظ می‌شود.
 */
export async function deleteTask(
  userId: number,
  taskId: number,
  date: string,
  scope: "today" | "all",
) {
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");
  db.transaction((tx) => {
    const task = tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .get();
    if (!task) throw new TaskNotFoundError();

    if (task.type === "once") {
      if (task.startDate !== date) throw new TaskNotOnDateError();
      tx.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId))).run();
      return;
    }

    if (scope === "today") {
      if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
      tx.insert(taskExclusions).values({ taskId, date }).onConflictDoNothing().run();
      tx.delete(taskCompletions)
        .where(and(eq(taskCompletions.taskId, taskId), eq(taskCompletions.date, date)))
        .run();
      return;
    }

    if (date <= task.startDate) {
      tx.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId))).run();
      return;
    }

    const effectiveEnd = task.endDate && task.endDate <= date ? task.endDate : date;
    if (effectiveEnd !== task.endDate) {
      tx.update(tasks)
        .set({ endDate: effectiveEnd })
        .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
        .run();
    }
    tx.delete(taskCompletions)
      .where(and(eq(taskCompletions.taskId, taskId), gte(taskCompletions.date, effectiveEnd)))
      .run();
    tx.delete(taskExclusions)
      .where(and(eq(taskExclusions.taskId, taskId), gte(taskExclusions.date, effectiveEnd)))
      .run();
  });
}
