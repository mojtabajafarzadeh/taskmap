import { getConfig } from "@/lib/config";
import { hasDatabaseContext } from "@/db/context";
import {
  processInboxForRuntime,
  processOutboxBatchForRuntime,
  sanitizeError,
  updateHeartbeat,
  type TelegramWorkerRuntime,
} from "./worker-core";

type WorkerGlobal = TelegramWorkerRuntime & {
  inboxTimer: ReturnType<typeof setInterval>;
  outboxTimer: ReturnType<typeof setInterval>;
  heartbeatTimer: ReturnType<typeof setInterval>;
};

const globalForWorker = globalThis as typeof globalThis & {
  __taskmapTelegramWorker?: WorkerGlobal;
};

function runtimeOf(worker: WorkerGlobal): TelegramWorkerRuntime {
  return worker;
}

function processInbox() {
  const worker = globalForWorker.__taskmapTelegramWorker;
  if (!worker || !hasDatabaseContext()) return;
  processInboxForRuntime(runtimeOf(worker));
}

async function processOutboxBatch() {
  const worker = globalForWorker.__taskmapTelegramWorker;
  if (!worker || !hasDatabaseContext()) return;
  await processOutboxBatchForRuntime(runtimeOf(worker));
}

export function wakeTelegramWorker() {
  if (!globalForWorker.__taskmapTelegramWorker) return;
  setTimeout(() => {
    processInbox();
    void processOutboxBatch();
  }, 0);
}

/** worker پایدار Node/VPS؛ در حالت‌های telegram و vps اجرا می‌شود. */
export function startTelegramWorker() {
  if (globalForWorker.__taskmapTelegramWorker) return;
  const config = getConfig();
  if (config.mode !== "telegram" && config.mode !== "vps") return;
  if (config.error) {
    console.error("[telegram] worker not started: configuration is incomplete");
    return;
  }
  const workerId = `${process.pid}-${Math.random().toString(36).slice(2)}`;
  const worker: WorkerGlobal = {
    workerId,
    inboxRunning: false,
    outboxRunning: false,
    ticks: 0,
    lastChatAttemptAt: new Map<number, number>(),
    inboxTimer: setInterval(processInbox, 500),
    outboxTimer: setInterval(() => void processOutboxBatch(), 1000),
    heartbeatTimer: setInterval(() => {
      if (!hasDatabaseContext()) return;
      try {
        updateHeartbeat(config.botKey, runtimeOf(worker));
      } catch (error) {
        console.error("[telegram] heartbeat failed:", sanitizeError(error));
      }
    }, 5000),
  };
  globalForWorker.__taskmapTelegramWorker = worker;
  if (hasDatabaseContext()) {
    try {
      updateHeartbeat(config.botKey, runtimeOf(worker));
    } catch (error) {
      console.error("[telegram] heartbeat failed:", sanitizeError(error));
    }
  }
  wakeTelegramWorker();
  console.log("[telegram] worker started:", workerId);
}
