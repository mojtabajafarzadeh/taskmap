import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { migrate } from "./migrations";

// مسیر فایل دیتابیس؛ پیش‌فرض: data/tasks.db
const dbPath = process.env.SQLITE_PATH ?? path.join(process.cwd(), "data", "tasks.db");

const globalForDb = globalThis as typeof globalThis & {
  __tasksSqlite?: Database.Database;
};

function createConnection() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  return sqlite;
}

export const sqlite = globalForDb.__tasksSqlite ?? createConnection();

// مهاجرت نسخه‌دار؛ همیشه اجرا می‌شود و نسخه‌های اعمال‌شده را رد می‌کند.
// کلید خارجی در زمان تغییر جدول‌ها خاموش است تا ALTER TABLE امن باشد.
sqlite.pragma("foreign_keys = OFF");
migrate(sqlite);
sqlite.pragma("foreign_keys = ON");

// یک اتصال برای همهٔ route chunkهای همان فرایند؛ مهاجرت هم با BEGIN IMMEDIATE دوباره بررسی می‌شود.
globalForDb.__tasksSqlite = sqlite;

export const db = drizzle(sqlite);
