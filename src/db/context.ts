export type SqliteRunResult = { changes: number };
export type SqliteStatement = {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): SqliteRunResult;
};
export type SqliteDriver = {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  transaction<T>(fn: () => T): T;
};

export type DatabaseRuntime = "node" | "durable-object";

type ActiveDatabase = {
  runtime: DatabaseRuntime;
  driver: SqliteDriver;
  db: unknown;
};

let active: ActiveDatabase | null = null;

export function setDatabaseContext(context: ActiveDatabase) {
  active = context;
}

function requireActive() {
  if (!active) throw new Error("database context is not initialized");
  return active;
}

export function getDatabaseRuntime(): DatabaseRuntime {
  return requireActive().runtime;
}

export function hasDatabaseContext() {
  return active !== null;
}

export function getSqlite(): SqliteDriver {
  return requireActive().driver;
}

export function getDb(): any {
  return requireActive().db;
}

function bindProxy<T extends object>(getTarget: () => T): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      const target = getTarget() as Record<PropertyKey, unknown>;
      const value = target[prop];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Proxyهای همگام؛ روش‌های Drizzle/ SQLite روی context فعال bind می‌شوند. */
export const db: any = bindProxy(() => getDb() as object);
export const sqlite: SqliteDriver = bindProxy(() => getSqlite() as object) as SqliteDriver;
