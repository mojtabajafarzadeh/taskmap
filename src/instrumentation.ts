export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.TASKMAP_RUNTIME === "worker") return;
  const { getConfig } = await import("@/lib/config");
  const config = getConfig();
  if (config.mode === "vps") {
    if (config.error) {
      console.error("[vps] runtime not started: configuration is incomplete");
      return;
    }
    const { startVpsRuntime } = await import("@/lib/vps-runtime");
    await startVpsRuntime();
    return;
  }
  const { startTelegramWorker } = await import("@/lib/telegram/worker");
  startTelegramWorker();
}
