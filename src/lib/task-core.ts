import { db, sqlite } from "@/db/context";
import { taskCompletions, taskEvents, taskExclusions, tasks } from "@/db/schema";
import { and, between, eq, gt, gte, isNull, lte, or, sql } from "drizzle-orm";
import {
  countDaysInclusive,
  dailyStartDate,
  isValidDate,
  rangeFor,
  todayKeyIn,
} from "./dates";
import { summarizeStats, type Stats } from "./stats";
import {
  CREATE_LIMIT_PER_MINUTE,
  InvalidInputError,
  MAX_STATS_DAYS,
  MAX_TASKS_PER_USER,
  RateLimitedError,
  RangeTooLongError,
  StorageLimitError,
  TaskNotFoundError,
  TaskNotOnDateError,
  VersionConflictError,
  taskAppliesToDate,
  type DayTask,
  type TaskRow,
} from "./task-types";
import { sqlAfter } from "./time";

/** این توابع همگام‌اند و باید داخل runTx (یا API/worker) اجرا شوند. */

export function findTaskForUser(userId: number, taskId: number): TaskRow | null {
  return (
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .get() ?? null
  );
}

export function getTasksForDateCore(userId: number, day: string): DayTask[] {
  const rows = db
    .select({
      id: tasks.id,
      title: tasks.title,
      type: tasks.type,
      version: taskEvents.version,
    })
    .from(tasks)
    .leftJoin(taskEvents, and(eq(taskEvents.taskId, tasks.id), eq(taskEvents.date, day)))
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
      version: t.version ?? 0,
    }));
}

export function getStatsCore(userId: number, from: string, to: string): Stats {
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
    .where(and(eq(tasks.userId, userId), between(taskCompletions.date, from, to)))
    .all();
  const exclusions = db
    .select({ taskId: taskExclusions.taskId, date: taskExclusions.date })
    .from(taskExclusions)
    .innerJoin(tasks, eq(tasks.id, taskExclusions.taskId))
    .where(and(eq(tasks.userId, userId), between(taskExclusions.date, from, to)))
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

export function getActivitySummaryCore(userId: number, today: string) {
  const { start, end } = rangeFor(today);
  const stats = getStatsCore(userId, start, end);
  return { stats, summary: summarizeStats(stats, today) };
}

export function getEventVersion(taskId: number, date: string) {
  return (
    db
      .select({ version: taskEvents.version })
      .from(taskEvents)
      .where(and(eq(taskEvents.taskId, taskId), eq(taskEvents.date, date)))
      .get()?.version ?? 0
  );
}

export function bumpEventVersion(taskId: number, date: string) {
  const row = db
    .insert(taskEvents)
    .values({ taskId, date, version: 1 })
    .onConflictDoUpdate({
      target: [taskEvents.taskId, taskEvents.date],
      set: { version: sql`${taskEvents.version} + 1` },
    })
    .returning({ version: taskEvents.version })
    .get();
  if (!row) throw new Error("failed to bump task event version");
  return row.version;
}

function requireTask(userId: number, taskId: number) {
  const task = findTaskForUser(userId, taskId);
  if (!task) throw new TaskNotFoundError();
  return task;
}

function isExcluded(taskId: number, date: string) {
  return Boolean(
    db
      .select()
      .from(taskExclusions)
      .where(and(eq(taskExclusions.taskId, taskId), eq(taskExclusions.date, date)))
      .get(),
  );
}

function isDone(taskId: number, date: string) {
  return Boolean(
    db
      .select()
      .from(taskCompletions)
      .where(and(eq(taskCompletions.taskId, taskId), eq(taskCompletions.date, date)))
      .get(),
  );
}

function writeCompletion(taskId: number, date: string, done: boolean) {
  if (done) {
    db.insert(taskCompletions).values({ taskId, date }).onConflictDoNothing().run();
  } else {
    db.delete(taskCompletions)
      .where(and(eq(taskCompletions.taskId, taskId), eq(taskCompletions.date, date)))
      .run();
  }
}

export function setCompletionCore(
  userId: number,
  taskId: number,
  date: string,
  done: boolean,
  expectedVersion?: number | null,
) {
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");
  const task = requireTask(userId, taskId);
  if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
  if (isExcluded(taskId, date)) throw new TaskNotOnDateError();

  const currentVersion = getEventVersion(taskId, date);
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== currentVersion) {
    throw new VersionConflictError();
  }
  const currentDone = isDone(taskId, date);
  if (currentDone === done) {
    return { changed: false, done, version: currentVersion };
  }
  writeCompletion(taskId, date, done);
  const version = bumpEventVersion(taskId, date);
  return { changed: true, done, version };
}

export function toggleCompletionCore(userId: number, taskId: number, date: string) {
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");
  const task = requireTask(userId, taskId);
  if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
  if (isExcluded(taskId, date)) throw new TaskNotOnDateError();
  const next = !isDone(taskId, date);
  writeCompletion(taskId, date, next);
  const version = bumpEventVersion(taskId, date);
  return { done: next, version };
}

/** تیک ربات: وضعیت مقصد و نسخهٔ رخداد را مقایسه می‌کند و نسخهٔ کهنه را تغییر نمی‌دهد. */
export function toggleToCore(
  userId: number,
  taskId: number,
  date: string,
  targetDone: boolean,
  expectedVersion: number,
) {
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");
  const task = requireTask(userId, taskId);
  if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
  if (isExcluded(taskId, date)) throw new TaskNotOnDateError();

  const currentDone = isDone(taskId, date);
  const currentVersion = getEventVersion(taskId, date);
  if (currentDone === targetDone) {
    return { changed: false, stale: false, done: currentDone, version: currentVersion };
  }
  if (currentVersion !== expectedVersion) {
    return { changed: false, stale: true, done: currentDone, version: currentVersion };
  }
  writeCompletion(taskId, date, targetDone);
  const version = bumpEventVersion(taskId, date);
  return { changed: true, stale: false, done: targetDone, version };
}

export function deleteTaskCore(
  userId: number,
  taskId: number,
  date: string,
  scope: "today" | "all",
) {
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");
  const task = requireTask(userId, taskId);

  if (task.type === "once") {
    if (task.startDate !== date) throw new TaskNotOnDateError();
    db.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId))).run();
    return;
  }

  if (!taskAppliesToDate(task, date)) throw new TaskNotOnDateError();
  if (isExcluded(taskId, date)) throw new TaskNotOnDateError();

  if (scope === "today") {
    db.insert(taskExclusions).values({ taskId, date }).onConflictDoNothing().run();
    writeCompletion(taskId, date, false);
    db.delete(taskEvents)
      .where(and(eq(taskEvents.taskId, taskId), eq(taskEvents.date, date)))
      .run();
    return;
  }

  // scope=all روی روز معتبر سری: در اولین روز سری را حذف می‌کند، وگرنه پایان را همان روز می‌گذارد.
  if (date === task.startDate) {
    db.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId))).run();
    return;
  }
  const effectiveEnd = date;
  if (task.endDate !== effectiveEnd) {
    db.update(tasks)
      .set({ endDate: effectiveEnd })
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .run();
  }
  db.delete(taskCompletions)
    .where(and(eq(taskCompletions.taskId, taskId), gte(taskCompletions.date, effectiveEnd)))
    .run();
  db.delete(taskExclusions)
    .where(and(eq(taskExclusions.taskId, taskId), gte(taskExclusions.date, effectiveEnd)))
    .run();
  db.delete(taskEvents)
    .where(and(eq(taskEvents.taskId, taskId), gte(taskEvents.date, effectiveEnd)))
    .run();
}

export function updateTitleCore(userId: number, taskId: number, rawTitle: string) {
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (!title || title.length > 200) throw new InvalidInputError("عنوان تسک نامعتبر است");
  requireTask(userId, taskId);
  const row = db
    .update(tasks)
    .set({ title })
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .returning()
    .get();
  if (!row) throw new TaskNotFoundError();
  return row;
}

export function createTaskCore(
  userId: number,
  rawTitle: string,
  rawType: unknown,
  date: unknown,
  timezone: string,
  options: { enforceCaps?: boolean } = {},
): TaskRow {
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (rawType !== "daily" && rawType !== "once") {
    throw new InvalidInputError("نوع تسک نامعتبر است");
  }
  const type = rawType;
  if (!title || title.length > 200) throw new InvalidInputError("عنوان تسک نامعتبر است");
  if (!isValidDate(date)) throw new InvalidInputError("تاریخ نامعتبر است");

  if (options.enforceCaps !== false) {
    const total = sqlite
      .prepare("SELECT COUNT(*) AS count FROM tasks WHERE user_id = ?")
      .get(userId) as { count: number };
    if (total.count >= MAX_TASKS_PER_USER) throw new StorageLimitError();
    const recent = sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM tasks WHERE user_id = ? AND created_at >= ?",
      )
      .get(userId, sqlAfter(-60)) as { count: number };
    if (recent.count >= CREATE_LIMIT_PER_MINUTE) throw new RateLimitedError(60);
  }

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

export {
  CREATE_LIMIT_PER_MINUTE,
  InvalidInputError,
  MAX_STATS_DAYS,
  MAX_TASKS_PER_USER,
  RateLimitedError,
  RangeTooLongError,
  StorageLimitError,
  TaskNotFoundError,
  TaskNotOnDateError,
  VersionConflictError,
  taskAppliesToDate,
};

