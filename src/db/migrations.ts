import type { SqliteDriver } from "./context";

type Migration = { version: number; name: string; up: (sqlite: SqliteDriver) => void };

function hasColumn(sqlite: SqliteDriver, table: string, column: string) {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((row) => row.name === column);
}

const migrations: Migration[] = [
  {
    version: 1,
    name: "baseline",
    up(sqlite) {
      // نسخهٔ اولیه (تک‌کاربره)؛ اگر دیتابیس از قبل وجود دارد، IF NOT EXISTS بی‌خطر است.
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS tasks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'once',
          start_date TEXT NOT NULL,
          end_date TEXT,
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        );
        CREATE TABLE IF NOT EXISTS task_completions (
          task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          PRIMARY KEY (task_id, date)
        );
        CREATE INDEX IF NOT EXISTS completions_date_idx ON task_completions(date);
        CREATE TABLE IF NOT EXISTS task_exclusions (
          task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          PRIMARY KEY (task_id, date)
        );
      `);
    },
  },
  {
    version: 2,
    name: "multi-user-telegram",
    up(sqlite) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          telegram_id INTEGER UNIQUE,
          chat_id INTEGER,
          username TEXT,
          first_name TEXT,
          timezone TEXT NOT NULL DEFAULT 'Asia/Tehran',
          settings TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        );
      `);

      if (!hasColumn(sqlite, "tasks", "user_id")) {
        sqlite.exec("ALTER TABLE tasks ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE");
      }

      // کاربر محلی قدیمی: تسک‌های قبلی به او نسبت داده می‌شوند.
      sqlite
        .prepare(
          "INSERT INTO users (telegram_id, timezone, settings) SELECT NULL, 'Asia/Tehran', '{}' WHERE NOT EXISTS (SELECT 1 FROM users WHERE telegram_id IS NULL)",
        )
        .run();
      const legacy = sqlite
        .prepare("SELECT id FROM users WHERE telegram_id IS NULL ORDER BY id LIMIT 1")
        .get() as { id: number } | undefined;
      if (legacy) {
        sqlite.prepare("UPDATE tasks SET user_id = ? WHERE user_id IS NULL").run(legacy.id);
      }

      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS tasks_user_idx ON tasks(user_id);
        CREATE INDEX IF NOT EXISTS tasks_user_dates_idx ON tasks(user_id, type, start_date, end_date);
        CREATE INDEX IF NOT EXISTS exclusions_date_idx ON task_exclusions(date);

        CREATE TABLE IF NOT EXISTS dashboard_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_id INTEGER NOT NULL,
          message_id INTEGER NOT NULL,
          selected_date TEXT NOT NULL,
          view TEXT NOT NULL DEFAULT 'day',
          updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          UNIQUE (user_id, chat_id)
        );
        CREATE INDEX IF NOT EXISTS dashboard_messages_user_idx ON dashboard_messages(user_id);

        CREATE TABLE IF NOT EXISTS telegram_updates (
          update_id INTEGER PRIMARY KEY,
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        );
      `);
    },
  },
  {
    version: 3,
    name: "durable-telegram-storage",
    up(sqlite) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS task_events (
          task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (task_id, date)
        );

        CREATE TABLE IF NOT EXISTS task_operations (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          op_id TEXT NOT NULL,
          request_hash TEXT NOT NULL,
          task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          PRIMARY KEY (user_id, op_id)
        );

        CREATE TABLE IF NOT EXISTS telegram_inbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bot_key TEXT NOT NULL,
          update_id INTEGER NOT NULL,
          chat_id INTEGER NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          UNIQUE (bot_key, update_id)
        );
        CREATE INDEX IF NOT EXISTS telegram_inbox_status_idx ON telegram_inbox(status, next_attempt_at);
        CREATE INDEX IF NOT EXISTS telegram_inbox_chat_idx ON telegram_inbox(chat_id, id);
      `);

      // بازسازی dashboard_messages برای message_id تهی و ستون‌های نسخه/صفحه/تایید.
      sqlite.exec(`
        CREATE TABLE dashboard_messages_v3 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_id INTEGER NOT NULL,
          message_id INTEGER,
          selected_date TEXT NOT NULL,
          date_mode TEXT NOT NULL DEFAULT 'fixed',
          view TEXT NOT NULL DEFAULT 'day',
          page INTEGER NOT NULL DEFAULT 0,
          confirm_data TEXT,
          view_epoch INTEGER NOT NULL DEFAULT 0,
          desired_revision INTEGER NOT NULL DEFAULT 0,
          published_revision INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          UNIQUE (user_id, chat_id)
        );
        INSERT INTO dashboard_messages_v3
          (id, user_id, chat_id, message_id, selected_date, date_mode, view, page,
           confirm_data, view_epoch, desired_revision, published_revision, updated_at)
        SELECT
          id, user_id, chat_id, message_id, selected_date, 'fixed',
          CASE WHEN view IN ('day','stats','help','settings','confirm_delete') THEN view ELSE 'day' END,
          0, NULL, 1, 0, 0, updated_at
        FROM dashboard_messages;
        DROP TABLE dashboard_messages;
        ALTER TABLE dashboard_messages_v3 RENAME TO dashboard_messages;
        CREATE UNIQUE INDEX IF NOT EXISTS dashboard_messages_user_chat_idx
          ON dashboard_messages(user_id, chat_id);
        CREATE INDEX IF NOT EXISTS dashboard_messages_user_idx ON dashboard_messages(user_id);
      `);

      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS telegram_outbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bot_key TEXT NOT NULL,
          dashboard_id INTEGER NOT NULL UNIQUE
            REFERENCES dashboard_messages(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_id INTEGER NOT NULL,
          desired_revision INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'ready',
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT,
          lease_until TEXT,
          lease_token TEXT,
          attempt_started_at TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        );
        CREATE INDEX IF NOT EXISTS telegram_outbox_status_idx
          ON telegram_outbox(status, next_attempt_at);
        CREATE INDEX IF NOT EXISTS telegram_outbox_user_idx ON telegram_outbox(user_id);

        CREATE TABLE IF NOT EXISTS telegram_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          bot_key TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          expires_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE INDEX IF NOT EXISTS telegram_sessions_user_idx
          ON telegram_sessions(user_id, expires_at);

        CREATE TABLE IF NOT EXISTS worker_state (
          id INTEGER PRIMARY KEY,
          bot_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          started_at TEXT NOT NULL,
          last_heartbeat_at TEXT NOT NULL
        );
      `);

      // ردیف‌های dedup قدیمی به‌عنوان پردازش‌شده منتقل می‌شوند؛ شناسهٔ استقرار قدیمی
      // معلوم نیست، پس bot_key آن‌ها legacy است و با کلید ربات جدید تداخل نمی‌کند.
      const hasOldUpdates = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'telegram_updates'")
        .get();
      if (hasOldUpdates) {
        sqlite.exec(`
          INSERT OR IGNORE INTO telegram_inbox
            (bot_key, update_id, chat_id, kind, payload, status)
          SELECT 'legacy', update_id, 0, 'legacy', NULL, 'done'
          FROM telegram_updates;
          DROP TABLE telegram_updates;
        `);
      }
    },
  },
  {
    version: 4,
    name: "telegram-chat-add-task",
    up(sqlite) {
      if (!hasColumn(sqlite, "dashboard_messages", "pending_data")) {
        sqlite.exec("ALTER TABLE dashboard_messages ADD COLUMN pending_data TEXT");
      }
    },
  },
  {
    version: 5,
    name: "telegram-vps-polling",
    up(sqlite) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS telegram_poll_state (
          id INTEGER PRIMARY KEY,
          bot_key TEXT NOT NULL,
          next_offset INTEGER NOT NULL DEFAULT 0,
          last_update_at TEXT,
          last_error TEXT,
          updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        );
      `);
    },
  },
];

export const LATEST_MIGRATION_VERSION = migrations.reduce(
  (max, migration) => Math.max(max, migration.version),
  0,
);

export function migrate(sqlite: SqliteDriver) {
  const migrationsTable = sqlite
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations' LIMIT 1",
    )
    .get();
  if (!migrationsTable) {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
      );
    `);
  }
  const applied = new Set(
    (sqlite.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map(
      (row) => row.version,
    ),
  );
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    sqlite.transaction(() => {
      // بررسی دوباره داخل تراکنش برای Node؛ در DO هم بی‌خطر است.
      const done = sqlite
        .prepare("SELECT 1 AS applied FROM schema_migrations WHERE version = ?")
        .get(migration.version);
      if (!done) {
        migration.up(sqlite);
        sqlite.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(migration.version);
      }
    });
  }
}
