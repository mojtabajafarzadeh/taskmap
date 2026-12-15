const chains = new Map<string, Promise<void>>();

/** اجرای ترتیبی کارهای هم‌کلید (مثلاً همهٔ کلیک‌های یک کاربر) */
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = chains.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, settled);
  void settled.finally(() => {
    if (chains.get(key) === settled) chains.delete(key);
  });
  return run;
}
