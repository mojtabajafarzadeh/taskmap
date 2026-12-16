import type { tasks } from "@/db/schema";

export const MAX_STATS_DAYS = 800;
export const MAX_TASKS_PER_USER = 5000;
export const CREATE_LIMIT_PER_MINUTE = 10;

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

export class VersionConflictError extends Error {
  constructor() {
    super("task changed on another client");
    this.name = "VersionConflictError";
  }
}

export class RateLimitedError extends Error {
  retryAfter: number;

  constructor(retryAfter = 60) {
    super("too many task creations");
    this.name = "RateLimitedError";
    this.retryAfter = retryAfter;
  }
}

export class StorageLimitError extends Error {
  constructor() {
    super("task storage limit reached");
    this.name = "StorageLimitError";
  }
}

export type TaskRow = typeof tasks.$inferSelect;

export type DayTask = {
  id: number;
  title: string;
  type: "daily" | "once";
  done: boolean;
  version: number;
};

export function taskAppliesToDate(
  task: Pick<TaskRow, "type" | "startDate" | "endDate">,
  day: string,
) {
  if (task.type === "once") return task.startDate === day;
  return task.startDate <= day && (!task.endDate || task.endDate > day);
}
