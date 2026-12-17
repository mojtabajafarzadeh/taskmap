import { db } from "@/db/context";
import { dashboardMessages } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { nowSql } from "@/lib/time";
import { enqueueOutboxForDashboard } from "./outbox-store";

export type DashboardRow = typeof dashboardMessages.$inferSelect;
export type StoredView = "day" | "stats";
export type DashboardView =
  | "day"
  | "stats"
  | "help"
  | "settings"
  | "confirm_delete"
  | "add_title"
  | "add_type";
export type DateMode = "today" | "fixed";

export type ConfirmData = {
  taskId: number;
  date: string;
  scope: "today" | "all";
  expiresAt: number;
};

export type PendingData = {
  title?: string;
  date?: string;
  sourceMessageId?: number;
  deleteMessageIds?: number[];
  notice?: string;
};

export type DashboardChangeOptions = {
  reactivate?: boolean;
  resetBackoff?: boolean;
};

export function storedView(value: string): StoredView {
  return value === "stats" ? "stats" : "day";
}

export function dashboardView(value: string): DashboardView {
  if (
    value === "stats" ||
    value === "help" ||
    value === "settings" ||
    value === "confirm_delete" ||
    value === "add_title" ||
    value === "add_type"
  ) {
    return value;
  }
  return "day";
}

export function dateMode(value: string): DateMode {
  return value === "today" ? "today" : "fixed";
}

export function parseConfirmData(raw: string | null | undefined): ConfirmData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const taskId = Number(parsed.taskId);
    const date = typeof parsed.date === "string" ? parsed.date : "";
    const scope = parsed.scope === "all" ? "all" : "today";
    const expiresAt = Number(parsed.expiresAt);
    if (!Number.isSafeInteger(taskId) || taskId <= 0) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (!Number.isFinite(expiresAt)) return null;
    return { taskId, date, scope, expiresAt };
  } catch {
    return null;
  }
}

export function serializeConfirmData(data: ConfirmData | null) {
  if (!data) return null;
  return JSON.stringify({
    taskId: data.taskId,
    date: data.date,
    scope: data.scope,
    expiresAt: data.expiresAt,
  });
}

export function parsePendingData(raw: string | null | undefined): PendingData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const data: PendingData = {};
    if (typeof parsed.title === "string" && parsed.title) data.title = parsed.title.slice(0, 200);
    if (typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
      data.date = parsed.date;
    }
    const sourceMessageId = Number(parsed.sourceMessageId);
    if (Number.isSafeInteger(sourceMessageId) && sourceMessageId > 0) {
      data.sourceMessageId = sourceMessageId;
    }
    if (Array.isArray(parsed.deleteMessageIds)) {
      const ids = parsed.deleteMessageIds
        .map((id) => Number(id))
        .filter((id) => Number.isSafeInteger(id) && id > 0)
        .slice(0, 8);
      if (ids.length > 0) data.deleteMessageIds = ids;
    }
    if (typeof parsed.notice === "string" && parsed.notice) data.notice = parsed.notice.slice(0, 300);
    return Object.keys(data).length > 0 ? data : null;
  } catch {
    return null;
  }
}

export function serializePendingData(data: PendingData | null) {
  if (!data) return null;
  const out: Record<string, unknown> = {};
  if (typeof data.title === "string" && data.title) out.title = data.title.slice(0, 200);
  if (typeof data.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    out.date = data.date;
  }
  const sourceMessageId = Number(data.sourceMessageId);
  if (Number.isSafeInteger(sourceMessageId) && sourceMessageId > 0) {
    out.sourceMessageId = sourceMessageId;
  }
  if (Array.isArray(data.deleteMessageIds)) {
    const ids = data.deleteMessageIds
      .map((id) => Number(id))
      .filter((id) => Number.isSafeInteger(id) && id > 0)
      .slice(0, 8);
    if (ids.length > 0) out.deleteMessageIds = ids;
  }
  if (typeof data.notice === "string" && data.notice) out.notice = data.notice.slice(0, 300);
  return Object.keys(out).length > 0 ? JSON.stringify(out) : null;
}

/** شناسه‌های در انتظار حذف تا اجرای job بعدی حفظ می‌شوند. */
function mergePendingDeletes(previous: string | null, next: PendingData | null) {
  const prev = parsePendingData(previous);
  const ids = Array.from(
    new Set([
      ...(prev?.deleteMessageIds ?? []),
      ...(prev?.sourceMessageId ? [prev.sourceMessageId] : []),
      ...(next?.deleteMessageIds ?? []),
      ...(next?.sourceMessageId ? [next.sourceMessageId] : []),
    ]),
  );
  if (ids.length === 0) return next;
  return { ...(next ?? {}), deleteMessageIds: ids };
}

export function getDashboardMessage(userId: number, chatId: number): DashboardRow | null {
  return (
    db
      .select()
      .from(dashboardMessages)
      .where(and(eq(dashboardMessages.userId, userId), eq(dashboardMessages.chatId, chatId)))
      .get() ?? null
  );
}

export function getDashboardByChatId(chatId: number): DashboardRow | null {
  return db.select().from(dashboardMessages).where(eq(dashboardMessages.chatId, chatId)).get() ?? null;
}

export function getDashboardMessagesForUser(userId: number): DashboardRow[] {
  return db
    .select()
    .from(dashboardMessages)
    .where(eq(dashboardMessages.userId, userId))
    .all();
}

export function createDashboardMessage(
  userId: number,
  chatId: number,
  input: {
    selectedDate: string;
    dateMode: DateMode;
    view: DashboardView;
    pendingData?: PendingData | null;
  },
  options: DashboardChangeOptions = {},
): DashboardRow {
  const now = nowSql();
  const row = db
    .insert(dashboardMessages)
    .values({
      userId,
      chatId,
      messageId: null,
      selectedDate: input.selectedDate,
      dateMode: input.dateMode,
      view: input.view,
      page: 0,
      confirmData: null,
      pendingData: serializePendingData(input.pendingData ?? null),
      viewEpoch: 1,
      desiredRevision: 1,
      publishedRevision: 0,
      updatedAt: now,
    })
    .returning()
    .get();
  if (!row) throw new Error("failed to create dashboard message");
  enqueueOutboxForDashboard(row, { reactivate: true, resetBackoff: true, ...options });
  return row;
}

/**
 * تغییر وضعیت داشبورد و ثبت job در همان تراکنش.
 * تغییر تاریخ/صفحه/نما/تایید حذف view_epoch را عوض می‌کند؛ تغییر تیک فقط desired_revision.
 */
export function updateDashboard(
  row: DashboardRow,
  changes: {
    selectedDate?: string;
    dateMode?: DateMode;
    view?: DashboardView;
    page?: number;
    confirmData?: ConfirmData | null;
    pendingData?: PendingData | null;
  },
  options: { viewChange?: boolean } & DashboardChangeOptions = {},
): DashboardRow {
  const now = nowSql();
  const nextDate = changes.selectedDate ?? row.selectedDate;
  const nextMode = changes.dateMode ?? dateMode(row.dateMode);
  const nextView = changes.view ?? dashboardView(row.view);
  const nextPage = changes.page ?? row.page;
  const nextConfirm =
    changes.confirmData !== undefined
      ? serializeConfirmData(changes.confirmData)
      : nextView === "confirm_delete"
        ? row.confirmData
        : null;
  const rawPending: PendingData | null =
    changes.pendingData !== undefined
      ? changes.pendingData
      : nextView === "add_title" || nextView === "add_type"
        ? parsePendingData(row.pendingData)
        : null;
  const nextPending = serializePendingData(mergePendingDeletes(row.pendingData, rawPending));

  const explicitViewChange =
    nextDate !== row.selectedDate ||
    nextMode !== row.dateMode ||
    nextView !== row.view ||
    nextPage !== row.page ||
    nextConfirm !== row.confirmData ||
    nextPending !== row.pendingData;

  const viewChange = options.viewChange === true || explicitViewChange;
  const updated = db
    .update(dashboardMessages)
    .set({
      selectedDate: nextDate,
      dateMode: nextMode,
      view: nextView,
      page: nextPage,
      confirmData: nextConfirm,
      pendingData: nextPending,
      viewEpoch: viewChange ? row.viewEpoch + 1 : row.viewEpoch,
      desiredRevision: row.desiredRevision + 1,
      updatedAt: now,
    })
    .where(eq(dashboardMessages.id, row.id))
    .returning()
    .get();
  if (!updated) throw new Error("dashboard update failed");
  enqueueOutboxForDashboard(updated, options);
  return updated;
}

/** بعد از تغییر در Mini App، نسخهٔ مطلوب همهٔ داشبوردهای کاربر بالا می‌رود. */
export function bumpUserDashboards(userId: number, options: DashboardChangeOptions = {}) {
  const rows = getDashboardMessagesForUser(userId);
  for (const row of rows) {
    updateDashboard(row, {}, options);
  }
}

export function deleteDashboardMessage(userId: number, chatId: number) {
  db.delete(dashboardMessages)
    .where(and(eq(dashboardMessages.userId, userId), eq(dashboardMessages.chatId, chatId)))
    .run();
}

/** منوی قبلی از تلگرام حذف می‌شود و یک پیام تازه با همان وضعیت روز ساخته می‌شود. */
export function resetDashboardMessage(
  row: DashboardRow,
  input: {
    selectedDate: string;
    dateMode: DateMode;
    pendingData?: PendingData | null;
  },
  options: DashboardChangeOptions = {},
): DashboardRow {
  const now = nowSql();
  const updated = db
    .update(dashboardMessages)
    .set({
      messageId: null,
      selectedDate: input.selectedDate,
      dateMode: input.dateMode,
      view: "day",
      page: 0,
      confirmData: null,
      pendingData: serializePendingData(input.pendingData ?? null),
      viewEpoch: row.viewEpoch + 1,
      desiredRevision: row.desiredRevision + 1,
      updatedAt: now,
    })
    .where(eq(dashboardMessages.id, row.id))
    .returning()
    .get();
  if (!updated) throw new Error("dashboard reset failed");
  enqueueOutboxForDashboard(updated, { reactivate: true, resetBackoff: true, ...options });
  return updated;
}
