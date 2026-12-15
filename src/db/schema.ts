import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  telegramId: integer("telegram_id").unique(),
  chatId: integer("chat_id"),
  username: text("username"),
  firstName: text("first_name"),
  timezone: text("timezone").notNull().default("Asia/Tehran"),
  settings: text("settings").notNull().default("{}"),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

// type: "daily" => تکرار شونده هر روز | "once" => فقط یک روز
// startDate: روز شروع (برای once همان روز تسک) با فرمت YYYY-MM-DD
// endDate: اگر تسک روزانه برای "همه روزها" حذف شود، از این روز به بعد ساخته نمی‌شود
export const tasks = sqliteTable(
  "tasks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    type: text("type").notNull().default("once"),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    index("tasks_user_idx").on(t.userId),
    index("tasks_user_dates_idx").on(t.userId, t.type, t.startDate, t.endDate),
  ],
);

export const taskCompletions = sqliteTable(
  "task_completions",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.date] }), index("completions_date_idx").on(t.date)],
);

// حذف یک تسک تکرار شونده فقط برای یک روز مشخص
export const taskExclusions = sqliteTable(
  "task_exclusions",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.date] }), index("exclusions_date_idx").on(t.date)],
);

// همان پیام داشبورد ربات برای هر چت؛ ربات با هر کلیک همین پیام را ویرایش می‌کند.
export const dashboardMessages = sqliteTable(
  "dashboard_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chatId: integer("chat_id").notNull(),
    messageId: integer("message_id").notNull(),
    selectedDate: text("selected_date").notNull(),
    view: text("view").notNull().default("day"),
    updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    uniqueIndex("dashboard_messages_user_chat_idx").on(t.userId, t.chatId),
    index("dashboard_messages_user_idx").on(t.userId),
  ],
);

// جلوگیری از اعمال دوبارهٔ Update در retry تلگرام
export const telegramUpdates = sqliteTable("telegram_updates", {
  updateId: integer("update_id").primaryKey(),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});
