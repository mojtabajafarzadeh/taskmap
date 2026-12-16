import { db } from "@/db/context";
import { dashboardMessages } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { nowSql } from "@/lib/time";
import { enqueueOutboxForDashboard } from "./outbox-store";

export type DashboardRow = typeof dashboardMessages.$inferSelect;
export type StoredView = "day" | "stats";
export type DashboardView = "day" | "stats" | "help" | "settings" | "confirm_delete";
export type DateMode = "today" | "fixed";

export type ConfirmData = {
  taskId: number;
  date: string;
  scope: "today" | "all";
  expiresAt: number;
};

export type DashboardChangeOptions = {
  reactivate?: boolean;
  resetBackoff?: boolean;
};

export function storedView(value: string): StoredView {
  return value === "stats" ? "stats" : "day";
}

export function dashboardView(value: string): DashboardView {
  if (value === "stats" || value === "help" || value === "settings" || value === "confirm_delete") {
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
  input: { selectedDate: string; dateMode: DateMode; view: DashboardView },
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
      viewEpoch: 1,
      desiredRevision: 1,
      publishedRevision: 0,
      updatedAt: now,
    })
    .returning()
    .get();
  if (!row) throw new Error("failed to create dashboard message");
  enqueueOutboxForDashboard(row, { reactivate: true, resetBackoff: true });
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

  const explicitViewChange =
    nextDate !== row.selectedDate ||
    nextMode !== row.dateMode ||
    nextView !== row.view ||
    nextPage !== row.page ||
    nextConfirm !== row.confirmData;

  const viewChange = options.viewChange === true || explicitViewChange;
  const updated = db
    .update(dashboardMessages)
    .set({
      selectedDate: nextDate,
      dateMode: nextMode,
      view: nextView,
      page: nextPage,
      confirmData: nextConfirm,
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
