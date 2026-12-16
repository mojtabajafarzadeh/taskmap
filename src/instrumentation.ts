export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.TASKMAP_RUNTIME === "worker") return;
  const [{ ensureNodeDatabase }, { startTelegramWorker }] = await Promise.all([
    import("@/db/node"),
    import("@/lib/telegram/worker"),
  ]);
  ensureNodeDatabase();
  startTelegramWorker();
}
