import { sqlite } from "@/db/context";
import { nowSql } from "@/lib/time";

export type InboxKind = "command" | "callback" | "legacy" | "text";

export type InboxRow = {
  id: number;
  bot_key: string;
  update_id: number;
  chat_id: number;
  kind: InboxKind;
  payload: string | null;
  status: "pending" | "done" | "failed";
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export const MAX_INBOX_ATTEMPTS = 8;

/** ثبت اتمیک Update با ON CONFLICT DO NOTHING؛ true یعنی تازه ثبت شد. */
export function enqueueInbox(
  botKey: string,
  updateId: number,
  chatId: number,
  kind: InboxKind,
  payload: unknown,
): boolean {
  const now = nowSql();
  const result = sqlite
    .prepare(
      `INSERT OR IGNORE INTO telegram_inbox
        (bot_key, update_id, chat_id, kind, payload, status, attempts, next_attempt_at,
         last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', 0, NULL, NULL, ?, ?)`,
    )
    .run(botKey, updateId, chatId, kind, payload === null ? null : JSON.stringify(payload), now, now);
  return result.changes > 0;
}

export function getPendingInboxChatIds(): number[] {
  return (
    sqlite
      .prepare("SELECT DISTINCT chat_id FROM telegram_inbox WHERE status = 'pending' ORDER BY chat_id")
      .all() as { chat_id: number }[]
  ).map((row) => row.chat_id);
}

/** سر صف هر چت؛ شکست قابل‌تلاش اجازه نمی‌دهد فرمان بعدی همان چت جلو بیفتد. */
export function getInboxHead(chatId: number): InboxRow | null {
  return (
    (sqlite
      .prepare(
        "SELECT * FROM telegram_inbox WHERE chat_id = ? AND status = 'pending' ORDER BY id ASC LIMIT 1",
      )
      .get(chatId) as InboxRow | undefined) ?? null
  );
}

export function markInboxDone(id: number) {
  sqlite
    .prepare(
      "UPDATE telegram_inbox SET status = 'done', payload = NULL, last_error = NULL, updated_at = ? WHERE id = ?",
    )
    .run(nowSql(), id);
}

export function markInboxFailure(
  id: number,
  attempts: number,
  nextAttemptAt: string | null,
  error: string,
) {
  const status = attempts >= MAX_INBOX_ATTEMPTS ? "failed" : "pending";
  sqlite
    .prepare(
      "UPDATE telegram_inbox SET status = ?, attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE id = ?",
    )
    .run(status, attempts, nextAttemptAt, error.slice(0, 300), nowSql(), id);
}

export function inboxBackoffAfterFailure(attempts: number) {
  if (attempts >= MAX_INBOX_ATTEMPTS) return null;
  const base = Math.min(60, Math.pow(2, Math.max(0, attempts - 1)));
  const jitter = Math.floor(Math.random() * 1000) / 1000;
  const seconds = Math.max(1, Math.min(60, base + jitter));
  return nowSql(new Date(Date.now() + seconds * 1000));
}

/** ردیف‌های پردازش‌شده فقط ۷ روز برای dedup می‌مانند؛ failed برای بررسی می‌ماند. */
export function pruneInbox() {
  const cutoff = nowSql(new Date(Date.now() - 7 * 24 * 3600 * 1000));
  sqlite
    .prepare("DELETE FROM telegram_inbox WHERE status = 'done' AND updated_at < ?")
    .run(cutoff);
}
