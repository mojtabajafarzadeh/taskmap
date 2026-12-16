import { sqlite } from "@/db";

/** تراکنش همگام better-sqlite3؛ همهٔ عملیات DB داخل آن باید sync باشند. */
export function runTx<T>(fn: () => T): T {
  return sqlite.transaction(fn)();
}
