// @ts-nocheck
import { DurableObject } from "cloudflare:workers";
import { sqlite } from "../src/db/context";
import { openDurableDatabase, type DurableObjectStorage } from "../src/db/do-driver";
import { getConfig } from "../src/lib/config";
import { runApiOperation } from "../src/lib/api-operation";
import type { OperationInput, OperationResult } from "../src/lib/operation-types";
import { exposeWorkerEnv } from "../src/lib/worker-env";
import {
  getReadyConfig,
  processInboxForRuntime,
  processOutboxBatchForRuntime,
  sanitizeError,
  updateHeartbeat,
  type TelegramWorkerRuntime,
} from "../src/lib/telegram/worker-core";
import { MAX_OUTBOX_ATTEMPTS, recoverExpiredOutbox } from "../src/lib/telegram/outbox-store";
import { runTx } from "../src/lib/tx";

type Env = Record<string, unknown>;
type Ctx = import("cloudflare:workers").DurableObjectState;

const MAX_OUTBOX_ROUNDS_PER_ALARM = 8;

export class TaskmapStore extends DurableObject<Env> {
  private runtime: TelegramWorkerRuntime;
  private alarmRunning = false;
  private reschedule = false;

  constructor(ctx: Ctx, env: Env) {
    super(ctx, env);
    this.runtime = {
      workerId: "durable-object",
      inboxRunning: false,
      outboxRunning: false,
      ticks: 0,
      lastChatAttemptAt: new Map<number, number>(),
    };
    exposeWorkerEnv(env);
    ctx.blockConcurrencyWhile(async () => {
      openDurableDatabase(ctx.storage as DurableObjectStorage);
      this.beat();
    });
  }

  private beat() {
    try {
      const config = getReadyConfig();
      if (config.mode === "telegram" && !config.error) {
        updateHeartbeat(config.botKey, this.runtime);
      }
    } catch (error) {
      console.error("[telegram] heartbeat failed:", sanitizeError(error));
    }
  }

  async execute(kind: string, input: OperationInput): Promise<OperationResult> {
    this.beat();
    let result: OperationResult;
    try {
      result = runApiOperation(kind, input);
    } finally {
      // The DO RPC can finish as soon as this method resolves; await the alarm
      // write so Cloudflare does not discard it with the request.
      try {
        await this.scheduleNextAlarm();
      } catch (error) {
        console.error("[telegram] alarm scheduling failed:", sanitizeError(error));
      }
    }
    return result;
  }

  async alarm() {
    if (this.alarmRunning) return;
    this.alarmRunning = true;
    this.beat();
    try {
      const due = sqlite
        .prepare(
          "SELECT id FROM telegram_outbox WHERE status IN ('active','creating') AND lease_until IS NOT NULL AND lease_until <= ? LIMIT 1",
        )
        .get(new Date().toISOString());
      if (due) {
        runTx(() => recoverExpiredOutbox());
      }
      processInboxForRuntime(this.runtime);
      for (let i = 0; i < MAX_OUTBOX_ROUNDS_PER_ALARM; i++) {
        const processed = await processOutboxBatchForRuntime(this.runtime);
        if (!processed) break;
      }
    } catch (error) {
      console.error("[telegram] alarm failed:", sanitizeError(error));
    } finally {
      this.alarmRunning = false;
      this.beat();
      await this.scheduleNextAlarm().catch((error) =>
        console.error("[telegram] alarm scheduling failed:", sanitizeError(error)),
      );
    }
  }

  private async scheduleNextAlarm() {
    if (this.alarmRunning) {
      this.reschedule = true;
      return;
    }
    this.reschedule = false;
    const now = Date.now();
    let next: number | null = null;
    const consider = (time: number) => {
      if (!Number.isFinite(time)) return;
      next = next === null ? time : Math.min(next, time);
    };

    try {
      const inbox = sqlite
        .prepare(
          "SELECT next_attempt_at FROM telegram_inbox WHERE status = 'pending' ORDER BY COALESCE(next_attempt_at, '') ASC LIMIT 1",
        )
        .get() as { next_attempt_at: string | null } | undefined;
      if (inbox) {
        consider(inbox.next_attempt_at ? Date.parse(inbox.next_attempt_at) : now);
      }

      const outbox = sqlite
        .prepare(
          `SELECT chat_id, next_attempt_at, attempts FROM telegram_outbox
           WHERE status = 'ready' AND (next_attempt_at IS NOT NULL OR attempts < ?)
           ORDER BY COALESCE(next_attempt_at, '') ASC LIMIT 8`,
        )
        .all(MAX_OUTBOX_ATTEMPTS) as { chat_id: number; next_attempt_at: string | null; attempts: number }[];
      for (const row of outbox) {
        let dueAt = row.next_attempt_at ? Date.parse(row.next_attempt_at) : now;
        const last = this.runtime.lastChatAttemptAt.get(row.chat_id) ?? 0;
        dueAt = Math.max(dueAt, last + 1000);
        consider(dueAt);
      }

      const leased = sqlite
        .prepare(
          "SELECT lease_until FROM telegram_outbox WHERE status = 'active' AND lease_until IS NOT NULL ORDER BY lease_until ASC LIMIT 1",
        )
        .get() as { lease_until: string | null } | undefined;
      if (leased?.lease_until) consider(Date.parse(leased.lease_until) + 50);
    } catch (error) {
      console.error("[telegram] scheduler query failed:", sanitizeError(error));
      consider(now + 5000);
    }

    if (next === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    if (next <= now) {
      // اگر کار همین حالا آماده است کمی صبر می‌کنیم تا حلقهٔ بی‌پایان ایجاد نشود.
      const recentWork = this.runtime.lastChatAttemptAt.size > 0;
      next = now + (recentWork ? 100 : 0);
    }
    await this.ctx.storage.setAlarm(new Date(next));
  }
}
