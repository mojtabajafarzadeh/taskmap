import { TelegramRateLimitError } from "./api";
import { applyDashboardPayload } from "./apply";
import type { DashboardPayload } from "./dashboard";

type RenderJob = {
  userId: number;
  render: () => Promise<DashboardPayload | null>;
};

type ChatQueue = {
  running: boolean;
  pending: RenderJob | null;
  timer: ReturnType<typeof setTimeout> | null;
  nextAllowedAt: number;
};

// تقریباً ۱ پیام/ثانیه در هر چت (محدودیت تلگرام)؛ کلیک‌های سریع در یک درخواست ادغام می‌شوند.
const MIN_INTERVAL_MS = 1000;
const MAX_RETRY_DELAY_MS = 120_000;

const queues = new Map<number, ChatQueue>();

function getQueue(chatId: number): ChatQueue {
  let queue = queues.get(chatId);
  if (!queue) {
    queue = { running: false, pending: null, timer: null, nextAllowedAt: 0 };
    queues.set(chatId, queue);
  }
  return queue;
}

function pump(chatId: number) {
  const queue = getQueue(chatId);
  if (queue.running || queue.timer || !queue.pending) return;

  const wait = Math.max(0, queue.nextAllowedAt - Date.now());
  if (wait > 0) {
    queue.timer = setTimeout(() => {
      queue.timer = null;
      pump(chatId);
    }, wait);
    return;
  }

  const job = queue.pending;
  queue.pending = null;
  queue.running = true;

  void (async () => {
    try {
      const payload = await job.render();
      if (payload) await applyDashboardPayload(job.userId, chatId, payload);
    } catch (error) {
      if (error instanceof TelegramRateLimitError) {
        const delay = Math.min(
          Math.max(error.retryAfter, 1) * 1000,
          MAX_RETRY_DELAY_MS,
        );
        queue.nextAllowedAt = Math.max(queue.nextAllowedAt, Date.now() + delay);
        if (!queue.pending) queue.pending = job;
      } else {
        console.error(
          "[telegram] dashboard update failed:",
          error instanceof Error ? error.message : error,
        );
      }
    } finally {
      queue.running = false;
      queue.nextAllowedAt = Math.max(queue.nextAllowedAt, Date.now() + MIN_INTERVAL_MS);
      if (queue.pending) pump(chatId);
    }
  })();
}

/** آخرین رندر درخواستی برای این چت را (پس از رعایت فاصله/۴۲۹) اجرا می‌کند */
export function enqueueDashboardRender(
  chatId: number,
  userId: number,
  render: () => Promise<DashboardPayload | null>,
) {
  const queue = getQueue(chatId);
  queue.pending = { userId, render };
  pump(chatId);
}
