import { sqlite } from "@/db";
import { getConfig } from "@/lib/config";
import { nowSql, sqlAfter } from "@/lib/time";
import { runTx } from "@/lib/tx";
import { getUserByIdCore } from "@/lib/user-core";
import {
  editMessageText,
  isChatUnavailableError,
  sendMessage,
  TelegramApiError,
  TelegramMessageGoneError,
  TelegramMessageNotModifiedError,
  TelegramRateLimitError,
} from "./api";
import { buildDashboard } from "./dashboard";
import { handleInboxAction, type InboxPayload } from "./handler";
import {
  getInboxHead,
  getPendingInboxChatIds,
  inboxBackoffAfterFailure,
  markInboxDone,
  markInboxFailure,
  pruneInbox,
} from "./inbox";
import {
  backoffAfterFailure,
  completeOutboxCreate,
  completeOutboxEdit,
  getDueOutboxRows,
  leaseOutboxJob,
  MAX_OUTBOX_ATTEMPTS,
  outboxMessageGone,
  recoverExpiredOutbox,
  rescheduleOutbox,
  type OutboxJob,
} from "./outbox-store";

type WorkerGlobal = {
  workerId: string;
  inboxRunning: boolean;
  outboxRunning: boolean;
  inboxTimer: ReturnType<typeof setInterval>;
  outboxTimer: ReturnType<typeof setInterval>;
  heartbeatTimer: ReturnType<typeof setInterval>;
  ticks: number;
};

const globalForWorker = globalThis as typeof globalThis & {
  __taskmapTelegramWorker?: WorkerGlobal;
};

const MAX_CONCURRENT_OUTBOX = 4;
const PER_CHAT_INTERVAL_MS = 1000;
const lastChatAttemptAt = new Map<number, number>();

function sanitizeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").slice(0, 300);
}

function updateHeartbeat(botKey: string, worker: WorkerGlobal) {
  sqlite
    .prepare(
      `INSERT INTO worker_state (id, bot_key, worker_id, started_at, last_heartbeat_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         bot_key = excluded.bot_key,
         worker_id = excluded.worker_id,
         started_at = excluded.started_at,
         last_heartbeat_at = excluded.last_heartbeat_at`,
    )
    .run(botKey, worker.workerId, worker.workerId, nowSql());
}

function processInboxHead(chatId: number) {
  const now = nowSql();
  const head = getInboxHead(chatId);
  if (!head) return;
  if (head.next_attempt_at && head.next_attempt_at > now) return;

  try {
    runTx(() => {
      const fresh = getInboxHead(chatId);
      if (!fresh || fresh.id !== head.id || fresh.status !== "pending") return;
      if (fresh.next_attempt_at && fresh.next_attempt_at > nowSql()) return;
      if (!fresh.payload) throw new Error("missing inbox payload");
      const payload = JSON.parse(fresh.payload) as InboxPayload;
      handleInboxAction(payload);
      markInboxDone(fresh.id);
    });
  } catch (error) {
    const attempts = head.attempts + 1;
    const next = inboxBackoffAfterFailure(attempts);
    runTx(() => markInboxFailure(head.id, attempts, next, sanitizeError(error)));
    console.error("[telegram] inbox action failed:", sanitizeError(error));
  }
}

function processInbox() {
  const worker = globalForWorker.__taskmapTelegramWorker;
  if (!worker || worker.inboxRunning) return;
  worker.inboxRunning = true;
  try {
    for (const chatId of getPendingInboxChatIds()) {
      processInboxHead(chatId);
    }
    worker.ticks++;
    if (worker.ticks % 60 === 0) runTx(() => pruneInbox());
  } catch (error) {
    console.error("[telegram] inbox scan failed:", sanitizeError(error));
  } finally {
    worker.inboxRunning = false;
  }
}

type ErrorKind = "rate" | "unavailable" | "permanent" | "transient";

function classifyError(error: unknown): { kind: ErrorKind; retryAfter?: number } {
  if (error instanceof TelegramRateLimitError) {
    return { kind: "rate", retryAfter: error.retryAfter };
  }
  if (isChatUnavailableError(error)) return { kind: "unavailable" };
  if (error instanceof TelegramApiError) {
    if (error.code === 0 || error.code >= 500) return { kind: "transient" };
    return { kind: "permanent" };
  }
  return { kind: "transient" };
}

function handleCreateFailure(job: OutboxJob, error: unknown) {
  const classified = classifyError(error);
  const message = sanitizeError(error);
  if (classified.kind === "rate") {
    const attempts = job.attempts + 1;
    const exhausted = attempts >= MAX_OUTBOX_ATTEMPTS;
    runTx(() =>
      rescheduleOutbox(job, {
        status: "ready",
        attempts,
        nextAttemptAt: exhausted ? null : sqlAfter(Math.max(1, classified.retryAfter ?? 1)),
        error: message,
      }),
    );
    console.warn("[telegram] create rate limited:", message);
    return;
  }
  if (classified.kind === "unavailable" || classified.kind === "permanent") {
    runTx(() =>
      rescheduleOutbox(job, {
        status: "unavailable",
        attempts: 0,
        nextAttemptAt: null,
        error: message,
      }),
    );
    console.error("[telegram] create rejected:", message);
    return;
  }
  // ارسال نامطمئن: ممکن است پیام ساخته شده باشد؛ فقط /start یا /today تازه مجاز است.
  runTx(() =>
    rescheduleOutbox(job, {
      status: "uncertain",
      attempts: 0,
      nextAttemptAt: null,
      error: `send result unknown: ${message}`,
    }),
  );
  console.error("[telegram] create result uncertain:", message);
}

function handleEditFailure(job: OutboxJob, error: unknown) {
  const classified = classifyError(error);
  const message = sanitizeError(error);
  if (classified.kind === "rate") {
    const attempts = job.attempts + 1;
    const exhausted = attempts >= MAX_OUTBOX_ATTEMPTS;
    runTx(() =>
      rescheduleOutbox(job, {
        status: "ready",
        attempts,
        nextAttemptAt: exhausted ? null : sqlAfter(Math.max(1, classified.retryAfter ?? 1)),
        error: message,
      }),
    );
    console.warn("[telegram] edit rate limited:", message);
    return;
  }
  if (classified.kind === "unavailable" || classified.kind === "permanent") {
    runTx(() =>
      rescheduleOutbox(job, {
        status: "unavailable",
        attempts: 0,
        nextAttemptAt: null,
        error: message,
      }),
    );
    console.error("[telegram] edit rejected:", message);
    return;
  }
  const attempts = job.attempts + 1;
  const next = backoffAfterFailure(attempts);
  runTx(() =>
    rescheduleOutbox(job, {
      status: "ready",
      attempts,
      nextAttemptAt: next,
      error: message,
    }),
  );
  if (next) console.warn("[telegram] edit failed; will retry:", message);
  else console.error("[telegram] edit failed; retries exhausted:", message);
}

async function runOutboxJob(job: OutboxJob) {
  const markup = job.payload.replyMarkup as Parameters<typeof sendMessage>[2];
  if (job.kind === "create") {
    try {
      const sent = await sendMessage(job.chatId, job.payload.text, markup);
      runTx(() => completeOutboxCreate(job, sent.message_id));
    } catch (error) {
      handleCreateFailure(job, error);
    }
    return;
  }

  try {
    await editMessageText(job.chatId, job.messageId ?? 0, job.payload.text, markup);
    runTx(() => completeOutboxEdit(job));
  } catch (error) {
    if (error instanceof TelegramMessageNotModifiedError) {
      runTx(() => completeOutboxEdit(job));
      return;
    }
    if (error instanceof TelegramMessageGoneError) {
      runTx(() => outboxMessageGone(job));
      console.warn("[telegram] dashboard message is gone; a fresh one will be sent");
      return;
    }
    handleEditFailure(job, error);
  }
}

async function processOutboxBatch() {
  const worker = globalForWorker.__taskmapTelegramWorker;
  if (!worker || worker.outboxRunning) return;
  worker.outboxRunning = true;
  try {
    runTx(() => recoverExpiredOutbox());
    const due = getDueOutboxRows(16);
    const jobs: OutboxJob[] = [];
    const nowMs = Date.now();
    for (const row of due) {
      if (jobs.length >= MAX_CONCURRENT_OUTBOX) break;
      const last = lastChatAttemptAt.get(row.chat_id) ?? 0;
      if (nowMs - last < PER_CHAT_INTERVAL_MS) continue;
      const job = runTx(() =>
        leaseOutboxJob(row.id, (dashboard) => {
          const user = getUserByIdCore(dashboard.userId);
          if (!user) return null;
          return {
            payload: buildDashboard(user, dashboard),
            renderedRevision: dashboard.desiredRevision,
          };
        }),
      );
      if (!job) continue;
      lastChatAttemptAt.set(row.chat_id, Date.now());
      jobs.push(job);
    }
    if (jobs.length > 0) await Promise.all(jobs.map((job) => runOutboxJob(job)));
  } catch (error) {
    console.error("[telegram] outbox batch failed:", sanitizeError(error));
  } finally {
    worker.outboxRunning = false;
  }
}

export function wakeTelegramWorker() {
  if (!globalForWorker.__taskmapTelegramWorker) return;
  setTimeout(() => {
    processInbox();
    void processOutboxBatch();
  }, 0);
}

/** worker پایدار کنار Next.js؛ فقط در حالت تلگرام معتبر و runtime نود اجرا می‌شود. */
export function startTelegramWorker() {
  if (globalForWorker.__taskmapTelegramWorker) return;
  const config = getConfig();
  if (config.mode !== "telegram") return; // حالت محلی: worker لازم نیست.
  if (config.error) {
    console.error("[telegram] worker not started: configuration is incomplete");
    return;
  }
  const workerId = `${process.pid}-${Math.random().toString(36).slice(2)}`;
  const worker: WorkerGlobal = {
    workerId,
    inboxRunning: false,
    outboxRunning: false,
    inboxTimer: setInterval(processInbox, 500),
    outboxTimer: setInterval(() => void processOutboxBatch(), 1000),
    heartbeatTimer: setInterval(() => {
      try {
        updateHeartbeat(config.botKey, worker);
      } catch (error) {
        console.error("[telegram] heartbeat failed:", sanitizeError(error));
      }
    }, 5000),
    ticks: 0,
  };
  globalForWorker.__taskmapTelegramWorker = worker;
  try {
    updateHeartbeat(config.botKey, worker);
  } catch (error) {
    console.error("[telegram] heartbeat failed:", sanitizeError(error));
  }
  wakeTelegramWorker();
  console.log("[telegram] worker started:", workerId);
}
