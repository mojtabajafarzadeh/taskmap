import type Database from "better-sqlite3";

type Migration = { version: number; name: string; up: (sqlite: Database.Database) => void };

function hasColumn(sqlite: Database.Database, table: string, column: string) {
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
];

export function migrate(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
    );
  `);
  const applied = new Set(
    (sqlite.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map(
      (row) => row.version,
    ),
  );
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      migration.up(sqlite);
      sqlite.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(migration.version);
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}
