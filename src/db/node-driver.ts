import type Database from "better-sqlite3";
import type { SqliteDriver } from "./context";

export function createNodeDriver(sqlite: Database.Database): SqliteDriver {
  return {
    exec(sql) {
      sqlite.exec(sql);
    },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        get: (...params) => statement.get(...params),
        all: (...params) => statement.all(...params),
        run: (...params) => {
          const result = statement.run(...params);
          return { changes: result.changes };
        },
      };
    },
    transaction(fn) {
      return sqlite.transaction(fn)();
    },
  };
}
