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
  __tasksDrizzleDb?: unknown;
};

/**
 * باز کردن دیتابیس فایل برای Node/VPS؛ در Worker این فایل با alias جایگزین stub می‌شود.
 *
 * Next در production برای instrumentation و route handlerها باندل‌های جدا می‌سازد و هر
 * باندل نسخهٔ جداگانه‌ای از state ماژول‌های `@/db/*` دارد. برای همین connection و context
 * روی globalThis نگه داشته می‌شوند و هر باندل خودش را به context فعال وصل می‌کند.
 */
export function ensureNodeDatabase() {
  if (globalForDb.__tasksNodeDbReady && globalForDb.__tasksSqlite) {
    if (!globalForDb.__tasksDrizzleDb) {
      globalForDb.__tasksDrizzleDb = drizzle(globalForDb.__tasksSqlite);
    }
    setDatabaseContext({
      runtime: "node",
      driver: createNodeDriver(globalForDb.__tasksSqlite),
      db: globalForDb.__tasksDrizzleDb,
    });
    return;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = OFF");
  const driver = createNodeDriver(sqlite);
  migrate(driver);
  sqlite.pragma("foreign_keys = ON");

  const db = drizzle(sqlite);
  globalForDb.__tasksSqlite = sqlite;
  globalForDb.__tasksDrizzleDb = db;
  globalForDb.__tasksNodeDbReady = true;
  setDatabaseContext({ runtime: "node", driver, db });
}

