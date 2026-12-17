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

// نسخهٔ تکمیل هر رخداد؛ مستقل از وجود/نبود تیک و پس از برداشتن تیک باقی می‌ماند.
export const taskEvents = sqliteTable(
  "task_events",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    version: integer("version").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.date] })],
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
    messageId: integer("message_id"),
    selectedDate: text("selected_date").notNull(),
    dateMode: text("date_mode").notNull().default("fixed"),
    view: text("view").notNull().default("day"),
    page: integer("page").notNull().default(0),
    confirmData: text("confirm_data"),
    pendingData: text("pending_data"),
    viewEpoch: integer("view_epoch").notNull().default(0),
    desiredRevision: integer("desired_revision").notNull().default(0),
    publishedRevision: integer("published_revision").notNull().default(0),
    updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    uniqueIndex("dashboard_messages_user_chat_idx").on(t.userId, t.chatId),
    index("dashboard_messages_user_idx").on(t.userId),
  ],
);

// دریافت پایدار وبهوک؛ payload پس از پردازش پاک می‌شود و ردیف فقط برای dedup می‌ماند.
export const telegramInbox = sqliteTable(
  "telegram_inbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    botKey: text("bot_key").notNull(),
    updateId: integer("update_id").notNull(),
    chatId: integer("chat_id").notNull(),
    kind: text("kind").notNull(),
    payload: text("payload"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: text("next_attempt_at"),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
    updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    uniqueIndex("telegram_inbox_bot_update_idx").on(t.botKey, t.updateId),
    index("telegram_inbox_status_idx").on(t.status, t.nextAttemptAt),
    index("telegram_inbox_chat_idx").on(t.chatId, t.id),
  ],
);

// یک job ادغام‌شدنی برای هر داشبورد؛ تحویل بیرونی فقط از worker.
export const telegramOutbox = sqliteTable(
  "telegram_outbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    botKey: text("bot_key").notNull(),
    dashboardId: integer("dashboard_id")
      .notNull()
      .unique()
      .references(() => dashboardMessages.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chatId: integer("chat_id").notNull(),
    desiredRevision: integer("desired_revision").notNull().default(0),
    status: text("status").notNull().default("ready"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: text("next_attempt_at"),
    leaseUntil: text("lease_until"),
    leaseToken: text("lease_token"),
    attemptStartedAt: text("attempt_started_at"),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
    updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    index("telegram_outbox_status_idx").on(t.status, t.nextAttemptAt),
    index("telegram_outbox_user_idx").on(t.userId),
  ],
);

// نشست opaque مینی‌اپ؛ فقط هش توکن در دیتابیس ذخیره می‌شود.
export const telegramSessions = sqliteTable(
  "telegram_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    botKey: text("bot_key").notNull(),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
  },
  (t) => [index("telegram_sessions_user_idx").on(t.userId, t.expiresAt)],
);

// نتیجهٔ ساخت تسک برای Idempotency-Key همان حساب.
export const taskOperations = sqliteTable(
  "task_operations",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    opId: text("op_id").notNull(),
    requestHash: text("request_hash").notNull(),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.opId] })],
);

// ضربان worker برای /api/ready در حالت تلگرام.
export const workerState = sqliteTable("worker_state", {
  id: integer("id").primaryKey(),
  botKey: text("bot_key").notNull(),
  workerId: text("worker_id").notNull(),
  startedAt: text("started_at").notNull(),
  lastHeartbeatAt: text("last_heartbeat_at").notNull(),
});

// offset و آخرین خطای long polling تلگرام در حالت VPS.
export const telegramPollState = sqliteTable("telegram_poll_state", {
  id: integer("id").primaryKey(),
  botKey: text("bot_key").notNull(),
  nextOffset: integer("next_offset").notNull().default(0),
  lastUpdateAt: text("last_update_at"),
  lastError: text("last_error"),
  updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});
