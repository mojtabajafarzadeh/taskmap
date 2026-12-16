import { runTx } from "./tx";
import {
  createTaskCore,
  deleteTaskCore,
  getActivitySummaryCore,
  getStatsCore,
  getTasksForDateCore,
  setCompletionCore,
  toggleCompletionCore,
  updateTitleCore,
} from "./task-core";
import type { DayTask, TaskRow } from "./task-types";

export {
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
} from "./task-types";
export type { DayTask, TaskRow };

/** تسک‌های یک روز کاربر؛ هر تسک نسخهٔ رخداد خودش را دارد */
export async function getTasksForDate(userId: number, day: string): Promise<DayTask[]> {
  return getTasksForDateCore(userId, day);
}

/** آمار روزانه (کل / انجام‌شده) برای بازه؛ بازهٔ بیش از ۸۰۰ روز رد می‌شود */
export async function getStats(userId: number, from: string, to: string) {
  return getStatsCore(userId, from, to);
}

export async function getActivitySummary(userId: number, today: string) {
  return getActivitySummaryCore(userId, today);
}

export async function createTask(
  userId: number,
  rawTitle: string,
  rawType: unknown,
  date: unknown,
  timezone: string,
  options: { enforceCaps?: boolean } = {},
): Promise<TaskRow> {
  return runTx(() => createTaskCore(userId, rawTitle, rawType, date, timezone, options));
}

export async function toggleCompletion(
  userId: number,
  taskId: number,
  date: string,
): Promise<{ done: boolean; version: number }> {
  return runTx(() => toggleCompletionCore(userId, taskId, date));
}

export async function setCompletion(
  userId: number,
  taskId: number,
  date: string,
  done: boolean,
  expectedVersion?: number | null,
) {
  return runTx(() => setCompletionCore(userId, taskId, date, done, expectedVersion));
}

export async function deleteTask(
  userId: number,
  taskId: number,
  date: string,
  scope: "today" | "all",
) {
  return runTx(() => deleteTaskCore(userId, taskId, date, scope));
}

export async function updateTaskTitle(userId: number, taskId: number, title: string) {
  return runTx(() => updateTitleCore(userId, taskId, title));
}
