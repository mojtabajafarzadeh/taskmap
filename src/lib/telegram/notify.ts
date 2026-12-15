import { isTelegramMode } from "@/lib/auth";
import { getUserById, type UserRow } from "@/lib/users";
import { buildDashboard, type DashboardPayload } from "./dashboard";
import { enqueueDashboardRender } from "./queue";
import {
  getDashboardMessage,
  getDashboardMessagesForUser,
  storedView,
  type DashboardRow,
} from "./state";

/** رندر داشبورد با تاریخ/نمای ذخیره‌شده (روز یا آمار) */
export function enqueueStoredDashboard(userId: number, chatId: number) {
  enqueueDashboardRender(chatId, userId, async () => {
    const row = await getDashboardMessage(userId, chatId);
    if (!row) return null;
    const user = await getUserById(userId);
    if (!user) return null;
    return buildDashboard(user, row.selectedDate, storedView(row.view));
  });
}

/** رندر سفارشی (راهنما، تنظیمات، تایید حذف) در همان پیام داشبورد */
export function enqueueCustomDashboard(
  userId: number,
  chatId: number,
  render: (user: UserRow, row: DashboardRow) => Promise<DashboardPayload | null>,
) {
  enqueueDashboardRender(chatId, userId, async () => {
    const row = await getDashboardMessage(userId, chatId);
    if (!row) return null;
    const user = await getUserById(userId);
    if (!user) return null;
    return render(user, row);
  });
}

/** بعد از تغییر در Mini App، پیام داشبورد همان کاربر best-effort به‌روز می‌شود */
export async function scheduleDashboardRefresh(userId: number): Promise<void> {
  if (!isTelegramMode()) return;
  const rows = await getDashboardMessagesForUser(userId);
  for (const row of rows) {
    enqueueStoredDashboard(userId, row.chatId);
  }
}
