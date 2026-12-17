import { getConfig } from "./config";

/** راه‌اندازی runtime حالت VPS: دیتابیس Node، worker تایمرها و long polling در صورت نیاز. */
export async function startVpsRuntime() {
  if (process.env.TASKMAP_RUNTIME === "worker") return;
  const config = getConfig();
  if (config.mode !== "vps") return;
  if (config.error) {
    console.error("[vps] runtime not started: configuration is incomplete");
    return;
  }

  const { ensureNodeDatabase } = await import("@/db/node");
  ensureNodeDatabase();

  if (config.testEnvironment) {
    console.warn(
      "[vps] TELEGRAM_TEST_ENV=1: every Bot API call goes to the Telegram test environment (/bot<token>/test/). A normal bot token is rejected there with Unauthorized; set TELEGRAM_TEST_ENV=0 for a real bot.",
    );
  }

  const { startTelegramWorker } = await import("./telegram/worker");
  startTelegramWorker();

  if (config.transport === "polling") {
    const { startTelegramPolling } = await import("./telegram/poller");
    startTelegramPolling();
  }
}
