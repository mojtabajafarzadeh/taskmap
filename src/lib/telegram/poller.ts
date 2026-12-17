import { getConfig } from "@/lib/config";
import { hasDatabaseContext } from "@/db/context";
import {
  answerCallbackQuery,
  getUpdates,
  TelegramApiError,
  TelegramPollingConflictError,
  TelegramRateLimitError,
} from "./api";
import { ingestTelegramUpdate } from "./ingest";
import { markPollingAlive, markPollingFailed, markPollingStarted } from "./poll-status";
import { getPollOffset, savePollError, savePollOffset } from "./poll-state";
import type { TelegramUpdate } from "./types";

const POLL_TIMEOUT_SECONDS = 25;
const CONFLICT_BACKOFF_MS = 30000;
const MAX_BACKOFF_MS = 60000;
const MIN_EMPTY_POLL_MS = 500;

type PollerState = { started: boolean };

const globalForPoller = globalThis as typeof globalThis & {
  __taskmapTelegramPoller?: PollerState;
};

function sanitizeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").slice(0, 300);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function nextBackoff(current: number) {
  if (current <= 0) return 1000;
  return Math.min(MAX_BACKOFF_MS, Math.max(1000, current * 2));
}

function isValidUpdate(update: unknown): update is TelegramUpdate {
  if (!update || typeof update !== "object") return false;
  const id = (update as { update_id?: unknown }).update_id;
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 0;
}

async function pollLoop(botKey: string, testEnvironment: boolean) {
  let backoff = 0;
  while (true) {
    try {
      markPollingAlive();
      const offset = getPollOffset(botKey);
      const startedAt = Date.now();
      const updates = await getUpdates(offset, POLL_TIMEOUT_SECONDS);
      markPollingAlive();
      if (updates.length === 0) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < MIN_EMPTY_POLL_MS) await sleep(MIN_EMPTY_POLL_MS - elapsed);
        backoff = 0;
        continue;
      }

      let nextOffset = offset;
      let failed = false;
      for (const update of updates) {
        if (!isValidUpdate(update)) {
          failed = true;
          console.error("[telegram] poll received invalid update:", sanitizeError(update));
          break;
        }
        try {
          const ingested = ingestTelegramUpdate(botKey, update);
          nextOffset = Math.max(nextOffset, update.update_id + 1);
          if (ingested.callbackQueryId) {
            try {
              await answerCallbackQuery(ingested.callbackQueryId, ingested.callbackText);
            } catch (error) {
              console.warn("[telegram] answerCallbackQuery failed:", sanitizeError(error));
            }
          }
        } catch (error) {
          failed = true;
          console.error("[telegram] poll ingest failed:", sanitizeError(error));
          break;
        }
      }

      if (nextOffset > offset) savePollOffset(botKey, nextOffset);
      if (failed) {
        backoff = nextBackoff(backoff);
        await sleep(backoff);
        continue;
      }
      backoff = 0;
    } catch (error) {
      const failureMessage = sanitizeError(error);
      markPollingFailed(failureMessage);
      if (error instanceof TelegramPollingConflictError) {
        const message = failureMessage;
        try {
          savePollError(botKey, message);
        } catch {
          // اگر DB در دسترس نبود، خطای اصلی همچنان لاگ می‌شود.
        }
        console.error(
          "[telegram] long polling conflict: a webhook is still active or another poller is running; run `npm run telegram:setup` to delete the webhook:",
          message,
        );
        backoff = CONFLICT_BACKOFF_MS;
      } else if (error instanceof TelegramRateLimitError) {
        backoff = Math.max(1000, error.retryAfter * 1000);
        console.warn("[telegram] long polling rate limited; retry after", error.retryAfter);
      } else if (error instanceof TelegramApiError) {
        if (error.code === 401 || error.code === 404) {
          // توکن ربات یا محیط API غلط است؛ تلاش پشت‌سرهم فایده‌ای ندارد.
          backoff = CONFLICT_BACKOFF_MS;
          console.error(
            testEnvironment
              ? "[telegram] long polling unauthorized: TELEGRAM_TEST_ENV=1 uses /bot<token>/test/ which only works for bots created in the Telegram test environment; set TELEGRAM_TEST_ENV=0 for a normal bot:"
              : "[telegram] long polling unauthorized: TELEGRAM_BOT_TOKEN is wrong or was revoked:",
            sanitizeError(error),
          );
        } else {
          backoff = nextBackoff(backoff);
          console.error("[telegram] long polling failed:", sanitizeError(error));
        }
      } else {
        backoff = nextBackoff(backoff);
        console.error("[telegram] long polling network failed:", sanitizeError(error));
      }
      await sleep(backoff);
    }
  }
}

export function startTelegramPolling() {
  if (globalForPoller.__taskmapTelegramPoller) return;
  const config = getConfig();
  if (config.mode !== "vps" || config.transport !== "polling" || config.error) return;
  if (!hasDatabaseContext()) {
    console.error("[telegram] long polling not started: database context is not ready");
    return;
  }
  globalForPoller.__taskmapTelegramPoller = { started: true };
  markPollingStarted();
  console.log("[telegram] long polling started:", config.botKey);
  void pollLoop(config.botKey, config.testEnvironment);
}
