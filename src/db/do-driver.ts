import { drizzle } from "drizzle-orm/durable-sqlite";
import type { SqliteDriver } from "./context";
import { setDatabaseContext } from "./context";
import { migrate } from "./migrations";

export type DurableObjectStorage = {
  sql: {
    exec(query: string, ...args: unknown[]): { toArray(): unknown[]; one(): unknown };
  };
  transactionSync<T>(fn: () => T): T;
  setAlarm(time: number | Date): unknown;
  getAlarm(): unknown;
  deleteAlarm(): unknown;
};

export function createDurableDriver(storage: DurableObjectStorage): SqliteDriver {
  const sql = storage.sql;
  return {
    exec(query) {
      sql.exec(query);
    },
    prepare(query) {
      return {
        get: (...params) => {
          const rows = sql.exec(query, ...params).toArray();
          return rows[0];
        },
        all: (...params) => sql.exec(query, ...params).toArray(),
        run: (...params) => {
          sql.exec(query, ...params);
          const row = sql.exec("SELECT changes() AS c").one() as { c?: number } | undefined;
          return { changes: Number(row?.c ?? 0) };
        },
      };
    },
    transaction(fn) {
      return storage.transactionSync(fn);
    },
  };
}

/** آماده‌سازی دیتابیس SQLite داخل Durable Object و اجرای migrationها. */
export function openDurableDatabase(storage: DurableObjectStorage) {
  const driver = createDurableDriver(storage);
  migrate(driver);
  try {
    driver.exec("PRAGMA foreign_keys = ON");
  } catch {
    // برخی نسخه‌های SQLite دوایر‌بل‌آبجکت PRAGMA را محدود می‌کنند؛ حذف‌های صریح در تراکنش‌ها امن می‌مانند.
  }
  const instance = drizzle(storage);
  setDatabaseContext({
    runtime: "durable-object",
    driver,
    db: instance,
  });
  return { driver, db: instance };
}
