import { db, sqlite } from "@/db";
import { dashboardMessages } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export type DashboardRow = typeof dashboardMessages.$inferSelect;
export type StoredView = "day" | "stats";

export function storedView(value: string): StoredView {
  return value === "stats" ? "stats" : "day";
}

export async function getDashboardMessage(
  userId: number,
  chatId: number,
): Promise<DashboardRow | null> {
  return (
    db
      .select()
      .from(dashboardMessages)
      .where(and(eq(dashboardMessages.userId, userId), eq(dashboardMessages.chatId, chatId)))
      .get() ?? null
  );
}

export async function getDashboardMessagesForUser(userId: number): Promise<DashboardRow[]> {
  return db
    .select()
    .from(dashboardMessages)
    .where(eq(dashboardMessages.userId, userId))
    .all();
}

export async function saveDashboardMessage(
  userId: number,
  chatId: number,
  messageId: number,
  selectedDate: string,
  view: StoredView,
) {
  db.insert(dashboardMessages)
    .values({
      userId,
      chatId,
      messageId,
      selectedDate,
      view,
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [dashboardMessages.userId, dashboardMessages.chatId],
      set: {
        messageId,
        selectedDate,
        view,
        updatedAt: new Date().toISOString(),
      },
    })
    .run();
}

export async function updateDashboardSelection(
  userId: number,
  chatId: number,
  selectedDate: string,
  view: StoredView,
) {
  db.update(dashboardMessages)
    .set({ selectedDate, view, updatedAt: new Date().toISOString() })
    .where(and(eq(dashboardMessages.userId, userId), eq(dashboardMessages.chatId, chatId)))
    .run();
}

export async function deleteDashboardMessage(userId: number, chatId: number) {
  db.delete(dashboardMessages)
    .where(and(eq(dashboardMessages.userId, userId), eq(dashboardMessages.chatId, chatId)))
    .run();
}

/** اگر کاربر در حال دیدن «امروز» بود و منطقهٔ زمانی عوض شد، داشبورد به امروز جدید برود. */
export async function moveDashboardsFromDate(
  userId: number,
  oldDate: string,
  newDate: string,
) {
  if (oldDate === newDate) return;
  db.update(dashboardMessages)
    .set({ selectedDate: newDate, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(dashboardMessages.userId, userId),
        eq(dashboardMessages.selectedDate, oldDate),
      ),
    )
    .run();
}

let claimCount = 0;

/** ثبت update_id برای جلوگیری از اعمال دوباره در retry تلگرام */
export function claimTelegramUpdate(updateId: number): boolean {
  const result = sqlite
    .prepare("INSERT OR IGNORE INTO telegram_updates (update_id) VALUES (?)")
    .run(updateId);
  claimCount++;
  if (claimCount % 500 === 0) {
    sqlite
      .prepare("DELETE FROM telegram_updates WHERE created_at < datetime('now', '-7 days')")
      .run();
  }
  return result.changes > 0;
}

export function releaseTelegramUpdate(updateId: number) {
  sqlite.prepare("DELETE FROM telegram_updates WHERE update_id = ?").run(updateId);
}
