import { sqlite } from "@/db/context";

/** تراکنش همگام؛ همهٔ عملیات DB داخل آن باید sync باشند. */
export function runTx<T>(fn: () => T): T {
  return sqlite.transaction(fn);
}
