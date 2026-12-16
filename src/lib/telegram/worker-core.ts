import { getConfig } from "@/lib/config";
import { nowSql, sqlAfter } from "@/lib/time";
import { runTx } from "@/lib/tx";
import { getUserByIdCore } from "@/lib/user-core";
import {
  deleteMessage,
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
import { sqlite } from "@/db/context";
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

export type TelegramWorkerRuntime = {
  workerId: string;
  inboxRunning: boolean;
  outboxRunning: boolean;
  ticks: number;
  lastChatAttemptAt: Map<number, number>;
};

export const MAX_CONCURRENT_OUTBOX = 4;
export const PER_CHAT_INTERVAL_MS = 1000;

export function sanitizeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").slice(0, 300);
}

export function updateHeartbeat(botKey: string, runtime: TelegramWorkerRuntime) {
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
    .run(botKey, runtime.workerId, runtime.workerId, nowSql());
}

export function processInboxHead(chatId: number) {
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

export function processInboxForRuntime(runtime: TelegramWorkerRuntime) {
  if (runtime.inboxRunning) return;
  runtime.inboxRunning = true;
  try {
    for (const chatId of getPendingInboxChatIds()) {
      processInboxHead(chatId);
    }
    runtime.ticks++;
    if (runtime.ticks % 60 === 0) runTx(() => pruneInbox());
  } catch (error) {
    console.error("[telegram] inbox scan failed:", sanitizeError(error));
  } finally {
    runtime.inboxRunning = false;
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
  for (const messageId of job.payload.deleteMessageIds ?? []) {
    try {
      await deleteMessage(job.chatId, messageId);
    } catch (error) {
      // پیام ممکن است قبلاً پاک شده یا قدیمی‌تر از ۴۸ ساعت باشد.
      console.warn("[telegram] delete input message failed:", sanitizeError(error));
    }
  }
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

export async function processOutboxBatchForRuntime(runtime: TelegramWorkerRuntime) {
  if (runtime.outboxRunning) return false;
  runtime.outboxRunning = true;
  let processed = false;
  try {
    runTx(() => recoverExpiredOutbox());
    const due = getDueOutboxRows(16);
    const jobs: OutboxJob[] = [];
    const nowMs = Date.now();
    for (const row of due) {
      if (jobs.length >= MAX_CONCURRENT_OUTBOX) break;
      const last = runtime.lastChatAttemptAt.get(row.chat_id) ?? 0;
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
      runtime.lastChatAttemptAt.set(row.chat_id, Date.now());
      jobs.push(job);
    }
    if (jobs.length > 0) {
      processed = true;
      await Promise.all(jobs.map((job) => runOutboxJob(job)));
    }
  } catch (error) {
    console.error("[telegram] outbox batch failed:", sanitizeError(error));
  } finally {
    runtime.outboxRunning = false;
  }
  return processed;
}

export function getReadyConfig() {
  return getConfig();
}
