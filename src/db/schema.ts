import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// type: "daily" => تکرار شونده هر روز | "once" => فقط یک روز
// startDate: روز شروع (برای once همان روز تسک) با فرمت YYYY-MM-DD
// endDate: اگر تسک روزانه برای "همه روزها" حذف شود، از این روز به بعد ساخته نمی‌شود
export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  type: text("type").notNull().default("once"),
  startDate: text("start_date").notNull(),
  endDate: text("end_date"),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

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
  (t) => [primaryKey({ columns: [t.taskId, t.date] })],
);
