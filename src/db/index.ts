import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

// مسیر فایل دیتابیس؛ پیش‌فرض: data/tasks.db
const dbPath = process.env.SQLITE_PATH ?? path.join(process.cwd(), "data", "tasks.db");

const globalForDb = globalThis as typeof globalThis & {
  __tasksSqlite?: Database.Database;
};

function createConnection() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  // ساخت خودکار جدول‌ها (نیازی به migration دستی نیست)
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
  return sqlite;
}

export const sqlite = globalForDb.__tasksSqlite ?? createConnection();

if (process.env.NODE_ENV !== "production") {
  globalForDb.__tasksSqlite = sqlite;
}

export const db = drizzle(sqlite);
