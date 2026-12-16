import { ensureNodeDatabase } from "@/db/node";
import { startTelegramWorker } from "@/lib/telegram/worker";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.TASKMAP_RUNTIME === "worker") return;
  ensureNodeDatabase();
  startTelegramWorker();
}
