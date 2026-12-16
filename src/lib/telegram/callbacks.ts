/**
 * قرارداد callback_data نسخه‌دار و کوتاه (حداکثر ۶۴ بایت ASCII).
 * تاریخ به‌صورت YYYYMMDD و عددها به base36 هستند.
 */

export class CallbackDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CallbackDataError";
  }
}

export type CallbackAction =
  | {
      kind: "toggle";
      taskId: number;
      date: string;
      targetDone: boolean;
      eventVersion: number;
      viewEpoch: number;
    }
  | { kind: "askDelete"; taskId: number; date: string; viewEpoch: number }
  | {
      kind: "confirmDelete";
      taskId: number;
      date: string;
      scope: "today" | "all";
      viewEpoch: number;
    }
  | { kind: "view"; mode: "fixed"; date: string; viewEpoch: number }
  | { kind: "view"; mode: "today"; viewEpoch: number }
  | { kind: "page"; mode: "fixed"; date: string; page: number; viewEpoch: number }
  | { kind: "page"; mode: "today"; page: number; viewEpoch: number }
  | { kind: "stats"; viewEpoch: number }
  | { kind: "help"; viewEpoch: number }
  | { kind: "settings"; viewEpoch: number }
  | { kind: "refresh"; viewEpoch: number }
  | { kind: "cancelDelete"; date: string; viewEpoch: number }
  | { kind: "add"; viewEpoch: number }
  | { kind: "addType"; taskType: "daily" | "once"; viewEpoch: number }
  | { kind: "addCancel"; viewEpoch: number }
  | { kind: "legacy" };

function fit(data: string) {
  if (data.length > 64) throw new CallbackDataError("callback_data exceeds 64 bytes");
  return data;
}

function b36(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new CallbackDataError("invalid integer");
  return value.toString(36);
}

export function encodeDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new CallbackDataError("invalid date");
  return date.replace(/-/g, "");
}

function decodeDate(code: string) {
  if (!/^\d{8}$/.test(code)) return null;
  const y = Number(code.slice(0, 4));
  const m = Number(code.slice(4, 6));
  const d = Number(code.slice(6, 8));
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return `${code.slice(0, 4)}-${code.slice(4, 6)}-${code.slice(6, 8)}`;
}

function parseB36(value: string, maxDigits = 12) {
  if (!new RegExp(`^[0-9a-z]{1,${maxDigits}}$`, "i").test(value)) return null;
  const n = Number.parseInt(value, 36);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function parseTaskId(value: string) {
  const n = parseB36(value, 12);
  return n !== null && n > 0 ? n : null;
}

function parseEpoch(value: string) {
  return parseB36(value, 12);
}

export function cbToggle(
  taskId: number,
  date: string,
  targetDone: boolean,
  eventVersion: number,
  viewEpoch: number,
) {
  return fit(
    `t:${b36(taskId)}:${encodeDate(date)}:${targetDone ? "1" : "0"}:${b36(eventVersion)}:${b36(viewEpoch)}`,
  );
}

export function cbAskDelete(taskId: number, date: string, viewEpoch: number) {
  return fit(`d:${b36(taskId)}:${encodeDate(date)}:${b36(viewEpoch)}`);
}

export function cbConfirmDelete(
  taskId: number,
  date: string,
  scope: "today" | "all",
  viewEpoch: number,
) {
  return fit(
    `c:${b36(taskId)}:${encodeDate(date)}:${scope === "all" ? "a" : "t"}:${b36(viewEpoch)}`,
  );
}

export function cbViewDate(date: string, viewEpoch: number) {
  return fit(`v:${encodeDate(date)}:${b36(viewEpoch)}`);
}

export function cbViewToday(viewEpoch: number) {
  return fit(`vt:${b36(viewEpoch)}`);
}

export function cbPageDate(date: string, page: number, viewEpoch: number) {
  return fit(`p:${encodeDate(date)}:${b36(page)}:${b36(viewEpoch)}`);
}

export function cbPageToday(page: number, viewEpoch: number) {
  return fit(`pt:${b36(page)}:${b36(viewEpoch)}`);
}

export function cbStats(viewEpoch: number) {
  return fit(`s:${b36(viewEpoch)}`);
}

export function cbHelp(viewEpoch: number) {
  return fit(`h:${b36(viewEpoch)}`);
}

export function cbSettings(viewEpoch: number) {
  return fit(`g:${b36(viewEpoch)}`);
}

export function cbRefresh(viewEpoch: number) {
  return fit(`r:${b36(viewEpoch)}`);
}

export function cbCancelDelete(date: string, viewEpoch: number) {
  return fit(`x:${encodeDate(date)}:${b36(viewEpoch)}`);
}

export function cbAdd(viewEpoch: number) {
  return fit(`a:${b36(viewEpoch)}`);
}

export function cbAddType(taskType: "daily" | "once", viewEpoch: number) {
  return fit(`at:${taskType === "daily" ? "d" : "o"}:${b36(viewEpoch)}`);
}

export function cbAddCancel(viewEpoch: number) {
  return fit(`ac:${b36(viewEpoch)}`);
}

/** callbackهای قدیمیِ بدون نسخه فقط legacy هستند و مجوز تغییر داده ندارند. */
export function parseCallbackData(data: unknown): CallbackAction | null {
  if (typeof data !== "string" || data.length === 0 || data.length > 64) return null;
  const parts = data.split(":");
  const head = parts[0];

  if (head === "t") {
    if (parts.length === 3) return { kind: "legacy" };
    if (parts.length !== 6) return null;
    const taskId = parseTaskId(parts[1]);
    const date = decodeDate(parts[2]);
    const done = parts[3];
    const eventVersion = parseEpoch(parts[4]);
    const viewEpoch = parseEpoch(parts[5]);
    if (!taskId || !date || (done !== "0" && done !== "1") || eventVersion === null || viewEpoch === null) {
      return null;
    }
    return { kind: "toggle", taskId, date, targetDone: done === "1", eventVersion, viewEpoch };
  }

  if (head === "d") {
    if (parts.length === 3) return { kind: "legacy" };
    if (parts.length !== 4) return null;
    const taskId = parseTaskId(parts[1]);
    const date = decodeDate(parts[2]);
    const viewEpoch = parseEpoch(parts[3]);
    if (!taskId || !date || viewEpoch === null) return null;
    return { kind: "askDelete", taskId, date, viewEpoch };
  }

  if (head === "c") {
    if (parts.length === 4) return { kind: "legacy" };
    if (parts.length !== 5) return null;
    const taskId = parseTaskId(parts[1]);
    const date = decodeDate(parts[2]);
    const scope = parts[3];
    const viewEpoch = parseEpoch(parts[4]);
    if (!taskId || !date || (scope !== "t" && scope !== "a") || viewEpoch === null) return null;
    return {
      kind: "confirmDelete",
      taskId,
      date,
      scope: scope === "a" ? "all" : "today",
      viewEpoch,
    };
  }

  if (head === "x") {
    if (parts.length === 2) return { kind: "legacy" };
    if (parts.length !== 3) return null;
    const date = decodeDate(parts[1]);
    const viewEpoch = parseEpoch(parts[2]);
    if (!date || viewEpoch === null) return null;
    return { kind: "cancelDelete", date, viewEpoch };
  }

  if (head === "v") {
    if (parts.length === 2) return { kind: "legacy" };
    if (parts.length !== 3) return null;
    const date = decodeDate(parts[1]);
    const viewEpoch = parseEpoch(parts[2]);
    if (!date || viewEpoch === null) return null;
    return { kind: "view", mode: "fixed", date, viewEpoch };
  }

  if (head === "vt") {
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    if (viewEpoch === null) return null;
    return { kind: "view", mode: "today", viewEpoch };
  }

  if (head === "p") {
    if (parts.length !== 4) return null;
    const date = decodeDate(parts[1]);
    const page = parseB36(parts[2], 6);
    const viewEpoch = parseEpoch(parts[3]);
    if (!date || page === null || viewEpoch === null) return null;
    return { kind: "page", mode: "fixed", date, page, viewEpoch };
  }

  if (head === "pt") {
    if (parts.length !== 3) return null;
    const page = parseB36(parts[1], 6);
    const viewEpoch = parseEpoch(parts[2]);
    if (page === null || viewEpoch === null) return null;
    return { kind: "page", mode: "today", page, viewEpoch };
  }

  if (head === "s") {
    if (parts.length === 1) return { kind: "legacy" };
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    return viewEpoch === null ? null : { kind: "stats", viewEpoch };
  }

  if (head === "h") {
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    return viewEpoch === null ? null : { kind: "help", viewEpoch };
  }

  if (head === "g") {
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    return viewEpoch === null ? null : { kind: "settings", viewEpoch };
  }

  if (head === "r") {
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    return viewEpoch === null ? null : { kind: "refresh", viewEpoch };
  }

  if (head === "a") {
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    return viewEpoch === null ? null : { kind: "add", viewEpoch };
  }

  if (head === "at") {
    if (parts.length !== 3) return null;
    const taskType = parts[1];
    const viewEpoch = parseEpoch(parts[2]);
    if ((taskType !== "d" && taskType !== "o") || viewEpoch === null) return null;
    return {
      kind: "addType",
      taskType: taskType === "d" ? "daily" : "once",
      viewEpoch,
    };
  }

  if (head === "ac") {
    if (parts.length !== 2) return null;
    const viewEpoch = parseEpoch(parts[1]);
    return viewEpoch === null ? null : { kind: "addCancel", viewEpoch };
  }

  return null;
}
