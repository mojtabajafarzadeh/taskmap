import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { migrate } from "./migrations";
import { setDatabaseContext } from "./context";
import { createNodeDriver } from "./node-driver";

const dbPath = process.env.SQLITE_PATH ?? path.join(process.cwd(), "data", "tasks.db");

const globalForDb = globalThis as typeof globalThis & {
  __tasksSqlite?: Database.Database;
  __tasksNodeDbReady?: boolean;
};

/** باز کردن دیتابیس فایل برای Node/VPS؛ در Worker این فایل با alias جایگزین stub می‌شود. */
export function ensureNodeDatabase() {
  if (globalForDb.__tasksNodeDbReady && globalForDb.__tasksSqlite) return;

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = globalForDb.__tasksSqlite ?? new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = OFF");
  const driver = createNodeDriver(sqlite);
  migrate(driver);
  sqlite.pragma("foreign_keys = ON");

  globalForDb.__tasksSqlite = sqlite;
  globalForDb.__tasksNodeDbReady = true;
  setDatabaseContext({
    runtime: "node",
    driver,
    db: drizzle(sqlite),
  });
}
