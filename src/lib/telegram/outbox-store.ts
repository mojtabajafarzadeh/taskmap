import { sqlite } from "@/db/context";
import { getConfig } from "@/lib/config";
import { nowSql } from "@/lib/time";
import type { DashboardRow, DashboardChangeOptions } from "./state";

export type OutboxRow = {
  id: number;
  bot_key: string;
  dashboard_id: number;
  user_id: number;
  chat_id: number;
  desired_revision: number;
  status: string;
  attempts: number;
  next_attempt_at: string | null;
  lease_until: string | null;
  lease_token: string | null;
  attempt_started_at: string | null;
  last_error: string | null;
};

export type OutboxJob = {
  outboxId: number;
  dashboardId: number;
  userId: number;
  chatId: number;
  messageId: number | null;
  kind: "create" | "edit";
  attemptToken: string;
  attempts: number;
  renderedRevision: number;
  desiredRevision: number;
  payload: { text: string; replyMarkup: unknown; deleteMessageIds?: number[] };
};

export const MAX_OUTBOX_ATTEMPTS = 8;
const LEASE_SECONDS = 30;

export function getOutboxByDashboard(dashboardId: number): OutboxRow | null {
  return (
    (sqlite
      .prepare("SELECT * FROM telegram_outbox WHERE dashboard_id = ?")
      .get(dashboardId) as OutboxRow | undefined) ?? null
  );
}

/** job ادغام‌شدنی به ازای داشبورد؛ نسخهٔ مطلوب و وضعیت را در یک تراکنش به‌روز می‌کند. */
export function enqueueOutboxForDashboard(
  dashboard: DashboardRow,
  options: DashboardChangeOptions = {},
) {
  const botKey = getConfig().botKey;
  const now = nowSql();
  const existing = getOutboxByDashboard(dashboard.id);
  if (!existing) {
    sqlite
      .prepare(
        `INSERT INTO telegram_outbox
          (bot_key, dashboard_id, user_id, chat_id, desired_revision, status, attempts,
           next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ready', 0, NULL, ?, ?)`,
      )
      .run(
        botKey,
        dashboard.id,
        dashboard.userId,
        dashboard.chatId,
        dashboard.desiredRevision,
        now,
        now,
      );
    return;
  }

  let status = existing.status;
  let attempts = existing.attempts;
  let nextAttemptAt = existing.next_attempt_at;
  let lastError = existing.last_error;
  let leaseUntil = existing.lease_until;
  let leaseToken = existing.lease_token;
  let attemptStartedAt = existing.attempt_started_at;

  const reactivate =
    options.reactivate === true && (status === "unavailable" || status === "uncertain");
  const exhausted = attempts >= MAX_OUTBOX_ATTEMPTS && nextAttemptAt === null;

  if (status === "unavailable") {
    if (reactivate) {
      status = "ready";
      attempts = 0;
      nextAttemptAt = null;
      lastError = null;
      leaseUntil = null;
      leaseToken = null;
      attemptStartedAt = null;
    }
  } else if (status === "uncertain") {
    if (reactivate) {
      status = "ready";
      attempts = 0;
      nextAttemptAt = null;
      lastError = null;
      leaseUntil = null;
      leaseToken = null;
      attemptStartedAt = null;
    }
  } else if (status === "ready") {
    if (options.resetBackoff || options.reactivate || exhausted) {
      attempts = 0;
      nextAttemptAt = null;
      lastError = null;
    }
  }

  sqlite
    .prepare(
      `UPDATE telegram_outbox SET
        desired_revision = MAX(desired_revision, ?),
        user_id = ?, chat_id = ?,
        status = ?, attempts = ?, next_attempt_at = ?, last_error = ?,
        lease_until = ?, lease_token = ?, attempt_started_at = ?,
        updated_at = ?
       WHERE id = ?`,
    )
    .run(
      dashboard.desiredRevision,
      dashboard.userId,
      dashboard.chatId,
      status,
      attempts,
      nextAttemptAt,
      lastError,
      leaseUntil,
      leaseToken,
      attemptStartedAt,
      now,
      existing.id,
    );
}

/** بازیابی leaseهای منقضی: creating → uncertain؛ active → retry با backoff. */
export function recoverExpiredOutbox() {
  const botKey = getConfig().botKey;
  const now = nowSql();
  const expired = sqlite
    .prepare(
      "SELECT * FROM telegram_outbox WHERE bot_key = ? AND status IN ('creating','active') AND lease_until IS NOT NULL AND lease_until <= ?",
    )
    .all(botKey, now) as OutboxRow[];
  for (const row of expired) {
    if (row.status === "creating") {
      sqlite
        .prepare(
          `UPDATE telegram_outbox SET
            status = 'uncertain', lease_until = NULL, lease_token = NULL,
            attempt_started_at = NULL, last_error = ?, updated_at = ?
           WHERE id = ? AND status = 'creating' AND lease_token = ?`,
        )
        .run("send result unknown after restart", now, row.id, row.lease_token ?? "");
      continue;
    }
    const attempts = row.attempts + 1;
    const exhausted = attempts >= MAX_OUTBOX_ATTEMPTS;
    const next = exhausted ? null : sqliteAfter(backoffSeconds(attempts));
    sqlite
      .prepare(
        `UPDATE telegram_outbox SET
          status = 'ready', attempts = ?, next_attempt_at = ?,
          lease_until = NULL, lease_token = NULL, attempt_started_at = NULL,
          last_error = ?, updated_at = ?
         WHERE id = ? AND status = 'active' AND lease_token = ?`,
      )
      .run(attempts, next, "edit lease expired", now, row.id, row.lease_token ?? "");
  }
}

function sqliteAfter(seconds: number) {
  return nowSql(new Date(Date.now() + seconds * 1000));
}

function backoffSeconds(attempt: number) {
  const base = Math.min(60, Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = Math.floor(Math.random() * 1000) / 1000;
  return Math.max(1, Math.min(60, base + jitter));
}

export function getDueOutboxRows(limit = 12): OutboxRow[] {
  const botKey = getConfig().botKey;
  const now = nowSql();
  return sqlite
    .prepare(
      `SELECT o.* FROM telegram_outbox o
       JOIN dashboard_messages d ON d.id = o.dashboard_id
       WHERE o.bot_key = ? AND o.status = 'ready'
         AND d.published_revision < d.desired_revision
         AND ((o.next_attempt_at IS NULL AND o.attempts < ?) OR (o.next_attempt_at IS NOT NULL AND o.next_attempt_at <= ?))
       ORDER BY COALESCE(o.next_attempt_at, '') ASC, o.id ASC
       LIMIT ?`,
    )
    .all(botKey, MAX_OUTBOX_ATTEMPTS, now, limit) as OutboxRow[];
}

/** رزرو job و ساخت payload از snapshot داشبورد در همان تراکنش. */
export function leaseOutboxJob(
  outboxId: number,
  build: (dashboard: DashboardRow) => {
    payload: { text: string; replyMarkup: unknown; deleteMessageIds?: number[] };
    renderedRevision: number;
  } | null,
): OutboxJob | null {
  const now = nowSql();
  const row = sqlite
    .prepare("SELECT * FROM telegram_outbox WHERE id = ? AND status = 'ready'")
    .get(outboxId) as OutboxRow | undefined;
  if (!row) return null;
  if (row.bot_key !== getConfig().botKey) return null;
  if (row.next_attempt_at && row.next_attempt_at > now) return null;
  if (!row.next_attempt_at && row.attempts >= MAX_OUTBOX_ATTEMPTS) return null;

  const dashboard = sqlite
    .prepare("SELECT * FROM dashboard_messages WHERE id = ?")
    .get(row.dashboard_id) as
    | {
        id: number;
        user_id: number;
        chat_id: number;
        message_id: number | null;
        selected_date: string;
        date_mode: string;
        view: string;
        page: number;
        confirm_data: string | null;
        pending_data: string | null;
        view_epoch: number;
        desired_revision: number;
        published_revision: number;
        updated_at: string;
      }
    | undefined;
  if (!dashboard) return null;
  if (dashboard.published_revision >= dashboard.desired_revision) {
    sqlite
      .prepare(
        "UPDATE telegram_outbox SET status = 'ready', attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = ? WHERE id = ?",
      )
      .run(now, row.id);
    return null;
  }

  const dashboardRow = {
    id: dashboard.id,
    userId: dashboard.user_id,
    chatId: dashboard.chat_id,
    messageId: dashboard.message_id,
    selectedDate: dashboard.selected_date,
    dateMode: dashboard.date_mode,
    view: dashboard.view,
    page: dashboard.page,
    confirmData: dashboard.confirm_data,
    pendingData: dashboard.pending_data,
    viewEpoch: dashboard.view_epoch,
    desiredRevision: dashboard.desired_revision,
    publishedRevision: dashboard.published_revision,
    updatedAt: dashboard.updated_at,
  } as DashboardRow;

  const rendered = build(dashboardRow);
  if (!rendered) return null;

  const kind: "create" | "edit" = dashboard.message_id === null ? "create" : "edit";
  const attemptToken = randomToken();
  const leaseUntil = sqliteAfter(LEASE_SECONDS);
  const status = kind === "create" ? "creating" : "active";
  const result = sqlite
    .prepare(
      `UPDATE telegram_outbox SET
        status = ?, lease_until = ?, lease_token = ?, attempt_started_at = ?, updated_at = ?
       WHERE id = ? AND status = 'ready'`,
    )
    .run(status, leaseUntil, attemptToken, now, now, row.id);
  if (result.changes <= 0) return null;

  return {
    outboxId: row.id,
    dashboardId: row.dashboard_id,
    userId: row.user_id,
    chatId: row.chat_id,
    messageId: dashboard.message_id,
    kind,
    attemptToken,
    attempts: row.attempts,
    renderedRevision: rendered.renderedRevision,
    desiredRevision: dashboard.desired_revision,
    payload: rendered.payload,
  };
}

function randomToken() {
  return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export function completeOutboxEdit(job: OutboxJob) {
  const now = nowSql();
  const changes = sqlite
    .prepare(
      `UPDATE telegram_outbox SET
        status = 'ready', attempts = 0, next_attempt_at = NULL, lease_until = NULL,
        lease_token = NULL, attempt_started_at = NULL, last_error = NULL, updated_at = ?
       WHERE id = ? AND lease_token = ?`,
    )
    .run(now, job.outboxId, job.attemptToken).changes;
  if (changes <= 0) return;
  sqlite
    .prepare(
      `UPDATE dashboard_messages SET
        published_revision = CASE WHEN published_revision < ? THEN ? ELSE published_revision END,
        updated_at = ?
       WHERE id = ?`,
    )
    .run(job.renderedRevision, job.renderedRevision, now, job.dashboardId);
  clearPendingDeletes(job.dashboardId, job.payload.deleteMessageIds ?? []);
}

/** فقط شناسه‌هایی که در همین job پاک شدند از pending_data برداشته می‌شوند. */
function clearPendingDeletes(dashboardId: number, deletedIds: number[]) {
  if (deletedIds.length === 0) return;
  const row = sqlite
    .prepare("SELECT message_id, pending_data FROM dashboard_messages WHERE id = ?")
    .get(dashboardId) as { message_id: number | null; pending_data: string | null } | undefined;
  if (!row || row.message_id === null || !row.pending_data) return;
  try {
    const parsed = JSON.parse(row.pending_data) as Record<string, unknown>;
    const deleted = new Set(deletedIds);
    if (Array.isArray(parsed.deleteMessageIds)) {
      const remaining = parsed.deleteMessageIds
        .map((id) => Number(id))
        .filter((id) => Number.isSafeInteger(id) && id > 0 && !deleted.has(id));
      if (remaining.length > 0) parsed.deleteMessageIds = remaining;
      else delete parsed.deleteMessageIds;
    }
    const sourceMessageId = Number(parsed.sourceMessageId);
    if (Number.isSafeInteger(sourceMessageId) && deleted.has(sourceMessageId)) {
      delete parsed.sourceMessageId;
    }
    const next = Object.keys(parsed).length > 0 ? JSON.stringify(parsed) : null;
    sqlite
      .prepare("UPDATE dashboard_messages SET pending_data = ? WHERE id = ?")
      .run(next, dashboardId);
  } catch {
    // pending_data نامعتبر را دست نمی‌زنیم.
  }
}

export function completeOutboxCreate(job: OutboxJob, messageId: number) {
  const now = nowSql();
  const changes = sqlite
    .prepare(
      `UPDATE telegram_outbox SET
        status = 'ready', attempts = 0, next_attempt_at = NULL, lease_until = NULL,
        lease_token = NULL, attempt_started_at = NULL, last_error = NULL, updated_at = ?
       WHERE id = ? AND lease_token = ?`,
    )
    .run(now, job.outboxId, job.attemptToken).changes;
  if (changes <= 0) return;
  sqlite
    .prepare(
      `UPDATE dashboard_messages SET
        message_id = ?,
        published_revision = CASE WHEN published_revision < ? THEN ? ELSE published_revision END,
        updated_at = ?
       WHERE id = ?`,
    )
    .run(messageId, job.renderedRevision, job.renderedRevision, now, job.dashboardId);
  clearPendingDeletes(job.dashboardId, job.payload.deleteMessageIds ?? []);
}

/** پیام قابل ویرایش نیست: شناسه پاک می‌شود و ارسال تازه در تلاش بعدی انجام می‌شود. */
export function outboxMessageGone(job: OutboxJob) {
  const now = nowSql();
  const changes = sqlite
    .prepare(
      `UPDATE telegram_outbox SET
        status = 'ready', attempts = 0, next_attempt_at = NULL, lease_until = NULL,
        lease_token = NULL, attempt_started_at = NULL, last_error = 'message gone', updated_at = ?
       WHERE id = ? AND lease_token = ?`,
    )
    .run(now, job.outboxId, job.attemptToken).changes;
  if (changes <= 0) return;
  sqlite
    .prepare(
      "UPDATE dashboard_messages SET message_id = NULL, published_revision = 0, updated_at = ? WHERE id = ?",
    )
    .run(now, job.dashboardId);
}

export function rescheduleOutbox(
  job: OutboxJob,
  input: {
    status: "ready" | "unavailable" | "uncertain";
    attempts: number;
    nextAttemptAt: string | null;
    error: string | null;
  },
) {
  sqlite
    .prepare(
      `UPDATE telegram_outbox SET
        status = ?, attempts = ?, next_attempt_at = ?, lease_until = NULL,
        lease_token = NULL, attempt_started_at = NULL, last_error = ?, updated_at = ?
       WHERE id = ? AND lease_token = ?`,
    )
    .run(
      input.status,
      input.attempts,
      input.nextAttemptAt,
      input.error,
      nowSql(),
      job.outboxId,
      job.attemptToken,
    );
}

export function backoffAfterFailure(attempts: number) {
  if (attempts >= MAX_OUTBOX_ATTEMPTS) return null;
  return sqliteAfter(backoffSeconds(attempts));
}
