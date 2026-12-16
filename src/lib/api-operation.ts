import { createHash } from "node:crypto";
import { getInitDataFromHeaders, InitDataError, validateInitData, verifyWebhookSecret } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { countDaysInclusive, isValidDate, isValidTimeZone, todayKeyIn } from "@/lib/dates";
import { getDatabaseRuntime, sqlite } from "@/db/context";
import { LATEST_MIGRATION_VERSION } from "@/db/migrations";
import {
  bumpUserDashboards,
  getDashboardByChatId,
} from "@/lib/telegram/state";
import { parseCallbackData } from "@/lib/telegram/callbacks";
import type { InboxUser } from "@/lib/telegram/handler";
import { enqueueInbox } from "@/lib/telegram/inbox";
import { createSession, getUserIdBySessionToken } from "@/lib/telegram/sessions";
import type { TelegramCallbackQuery, TelegramMessage, TelegramUpdate } from "@/lib/telegram/types";
import {
  createTaskCore,
  deleteTaskCore,
  findTaskForUser,
  getStatsCore,
  getTasksForDateCore,
  InvalidInputError,
  RateLimitedError,
  setCompletionCore,
  StorageLimitError,
  TaskNotFoundError,
  TaskNotOnDateError,
  updateTitleCore,
  VersionConflictError,
} from "@/lib/task-core";
import { MAX_STATS_DAYS, RangeTooLongError } from "@/lib/task-types";
import { sqlAfter } from "@/lib/time";
import { runTx } from "@/lib/tx";
import { getOrCreateLocalUserCore, getOrCreateTelegramUserCore, getUserByIdCore, patchUserCore, publicUser, type TaskSettings } from "@/lib/user-core";
import type { OperationInput, OperationResult } from "./operation-types";
import { ApiOperationError } from "./operation-types";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  Pragma: "no-cache",
};

function jsonResult(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return { status, headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(data) } satisfies OperationResult;
}

function errorResult(message: string, status: number, headers: Record<string, string> = {}) {
  return jsonResult({ error: message }, status, headers);
}

function parseJsonBody(input: OperationInput): unknown {
  const text = input.bodyText;
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiOperationError(400, "invalid json");
  }
}

function authenticate(input: OperationInput) {
  const config = getConfig();
  if (config.error) throw new ApiOperationError(503, "پیکربندی سرور کامل نیست");
  if (config.mode === "local") {
    return runTx(() => getOrCreateLocalUserCore());
  }
  const header = input.headers.authorization;
  const match = header ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  if (!match) throw new ApiOperationError(401, "نشست تلگرام نامعتبر است");
  const userId = getUserIdBySessionToken(match[1].trim(), config.botKey);
  if (!userId) throw new ApiOperationError(401, "نشست تلگرام منقضی شده است");
  const user = getUserByIdCore(userId);
  if (!user) throw new ApiOperationError(401, "نشست تلگرام نامعتبر است");
  return user;
}

function taskErrorResult(error: unknown) {
  if (error instanceof TaskNotFoundError) return errorResult("تسک پیدا نشد", 404);
  if (error instanceof TaskNotOnDateError) return errorResult("این تسک در این روز وجود ندارد", 404);
  if (error instanceof InvalidInputError) return errorResult(error.message, 400);
  if (error instanceof VersionConflictError) {
    return errorResult("این تسک از دستگاه دیگری تغییر کرد؛ تازه شد", 409);
  }
  return null;
}

function parseTaskId(raw: string | undefined) {
  if (!raw || !/^\d{1,12}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function webhookAnswer(callbackQueryId: string, text?: string): OperationResult {
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify({
      method: "answerCallbackQuery",
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 200) } : {}),
    }),
  };
}

function inboxUser(from: TelegramCallbackQuery["from"] | TelegramMessage["from"]): InboxUser {
  return { id: from?.id ?? 0, username: from?.username ?? null, firstName: from?.first_name ?? null };
}

function handleCallback(botKey: string, update: TelegramUpdate, cq: TelegramCallbackQuery): OperationResult {
  if (!cq.from || cq.from.is_bot) return webhookAnswer(cq.id);
  const message = cq.message;
  if (!message || !message.chat || message.chat.type !== "private") {
    return webhookAnswer(cq.id, "فقط در چت خصوصی");
  }
  const action = parseCallbackData(cq.data);
  if (!action) return webhookAnswer(cq.id, "دکمهٔ نامعتبر");
  const dashboard = getDashboardByChatId(message.chat.id);
  const from = inboxUser(cq.from);
  if (!dashboard) return webhookAnswer(cq.id, "این پیام قدیمی است؛ /start را بزن");
  if (dashboard.messageId !== message.message_id) {
    if (action.kind === "legacy") {
      enqueueInbox(botKey, update.update_id, dashboard.chatId, "legacy", {
        kind: "legacy",
        chatId: dashboard.chatId,
        messageId: dashboard.messageId ?? message.message_id,
        from,
      });
      return webhookAnswer(cq.id, "این دکمه قدیمی است؛ راهنما را ببین");
    }
    return webhookAnswer(cq.id, "این پیام قدیمی است؛ داشبورد تازه را ببین");
  }
  if (action.kind === "legacy") {
    enqueueInbox(botKey, update.update_id, dashboard.chatId, "legacy", {
      kind: "legacy",
      chatId: dashboard.chatId,
      messageId: message.message_id,
      from,
    });
    return webhookAnswer(cq.id, "این دکمه قدیمی است؛ راهنما را ببین");
  }
  enqueueInbox(botKey, update.update_id, dashboard.chatId, "callback", {
    kind: "callback",
    chatId: dashboard.chatId,
    messageId: message.message_id,
    from,
    action,
  });
  return webhookAnswer(cq.id);
}

function handleMessage(botKey: string, update: TelegramUpdate, message: TelegramMessage): OperationResult {
  if (!message.chat || !message.from || message.from.is_bot) return jsonResult({ ok: true });
  if (message.chat.type !== "private") return jsonResult({ ok: true });
  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text.startsWith("/")) {
    if (!text) return jsonResult({ ok: true });
    const dashboard = getDashboardByChatId(message.chat.id);
    if (!dashboard || dashboard.view !== "add_title") return jsonResult({ ok: true });
    enqueueInbox(botKey, update.update_id, message.chat.id, "text", {
      kind: "text",
      chatId: message.chat.id,
      messageId: message.message_id,
      from: inboxUser(message.from),
      text,
    });
    return jsonResult({ ok: true });
  }
  const command = text.split(/\s+/, 1)[0].split("@")[0].toLowerCase();
  if (!["/start", "/today", "/help", "/settings"].includes(command)) return jsonResult({ ok: true });
  enqueueInbox(botKey, update.update_id, message.chat.id, "command", {
    kind: "command",
    command,
    chatId: message.chat.id,
    messageId: message.message_id,
    from: inboxUser(message.from),
  });
  return jsonResult({ ok: true });
}

function handleTelegramWebhook(input: OperationInput): OperationResult {
  const config = getConfig();
  if (config.error) return errorResult("پیکربندی سرور کامل نیست", 503);
  if (config.mode !== "telegram") return errorResult("not found", 404);
  const secret = input.headers["x-telegram-bot-api-secret-token"] ?? null;
  if (!verifyWebhookSecret(secret, config.webhookSecret)) return errorResult("unauthorized", 401);
  let update: TelegramUpdate | null;
  try {
    update = input.bodyText.trim() ? (JSON.parse(input.bodyText) as TelegramUpdate) : null;
  } catch {
    return errorResult("invalid json", 400);
  }
  if (!update || typeof update !== "object" || !Number.isSafeInteger(update.update_id)) {
    return errorResult("invalid update", 400);
  }
  try {
    if (update.callback_query) return handleCallback(config.botKey, update, update.callback_query);
    if (update.message) return handleMessage(config.botKey, update, update.message);
    return jsonResult({ ok: true });
  } catch (error) {
    console.error("[telegram] webhook store failed:", error instanceof Error ? error.message : error);
    return errorResult("temporarily unavailable", 500);
  }
}

function handleTelegramSession(input: OperationInput): OperationResult {
  const config = getConfig();
  if (config.error) return errorResult("پیکربندی سرور کامل نیست", 503);
  if (config.mode !== "telegram") return errorResult("not found", 404);
  const rawInitData = getInitDataFromHeaders(input.headers);
  if (!rawInitData) return errorResult("init data is missing", 401);
  let init;
  try {
    init = validateInitData(rawInitData, { botToken: config.botToken, maxAgeSeconds: config.initDataMaxAge });
  } catch (error) {
    return errorResult(error instanceof InitDataError ? error.reason : "invalid init data", 401);
  }
  if (init.chatType && init.chatType !== "private" && init.chatType !== "sender") {
    return errorResult("فقط در چت خصوصی", 403);
  }
  try {
    const result = runTx(() => {
      const user = getOrCreateTelegramUserCore({
        id: init.user.id,
        chatId: init.user.id,
        username: init.user.username ?? null,
        firstName: init.user.firstName || null,
      });
      const session = createSession(user.id, config.botKey);
      return { user, session };
    });
    return jsonResult({
      token: result.session.token,
      expires_at: result.session.expiresAt,
      user: publicUser(result.user),
      today: todayKeyIn(result.user.timezone),
    });
  } catch (error) {
    console.error("[telegram] session exchange failed:", error instanceof Error ? error.message : error);
    return errorResult("temporarily unavailable", 503);
  }
}

function handleReady(): OperationResult {
  const checks = { db: false, migrations: false, config: false, worker: false };
  const config = getConfig();
  checks.config = config.mode === "local" ? !config.error : config.mode === "telegram" && !config.error;
  try {
    sqlite.prepare("select 1").get();
    checks.db = true;
    const row = sqlite.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as { version: number | null } | undefined;
    checks.migrations = (row?.version ?? 0) >= LATEST_MIGRATION_VERSION;
  } catch {
    checks.db = false;
    checks.migrations = false;
  }
  if (config.mode === "local") {
    checks.worker = true;
  } else if (config.mode === "telegram" && checks.db) {
    if (getDatabaseRuntime() === "durable-object") {
      checks.worker = checks.migrations;
    } else {
      try {
        const row = sqlite
          .prepare("SELECT bot_key, last_heartbeat_at FROM worker_state WHERE id = 1")
          .get() as { bot_key: string; last_heartbeat_at: string } | undefined;
        checks.worker = Boolean(row && row.bot_key === config.botKey && row.last_heartbeat_at >= sqlAfter(-20));
      } catch {
        checks.worker = false;
      }
    }
  }
  const ok = checks.db && checks.migrations && checks.config && checks.worker;
  return { status: ok ? 200 : 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, body: JSON.stringify({ ok, checks }) };
}

/** همهٔ منطق routeهای API در یک تابع همگام؛ در Node مباشر و در Worker داخل DO اجرا می‌شود. */
export function runApiOperation(kind: string, input: OperationInput): OperationResult {
  try {
    switch (kind) {
      case "health":
        try {
          sqlite.prepare("select 1").get();
          return jsonResult({ ok: true });
        } catch {
          return jsonResult({ ok: false }, 500);
        }
      case "ready":
        return handleReady();
      case "me.get": {
        const user = authenticate(input);
        return jsonResult({ user: publicUser(user), today: todayKeyIn(user.timezone) });
      }
      case "me.patch": {
        const user = authenticate(input);
        const body = parseJsonBody(input);
        if (!body || typeof body !== "object" || Array.isArray(body)) return errorResult("درخواست نامعتبر است", 400);
        const raw = body as Record<string, unknown>;
        const patch: { timezone?: string; settings?: Partial<TaskSettings> } = {};
        if (raw.timezone !== undefined) {
          if (!isValidTimeZone(raw.timezone)) return errorResult("منطقهٔ زمانی نامعتبر است", 400);
          patch.timezone = raw.timezone;
        }
        if (raw.settings !== undefined) {
          if (!raw.settings || typeof raw.settings !== "object" || Array.isArray(raw.settings)) return errorResult("تنظیمات نامعتبر است", 400);
          const settings = raw.settings as Record<string, unknown>;
          const settingsPatch: Partial<TaskSettings> = {};
          if (settings.intensityMode !== undefined) {
            if (settings.intensityMode !== "per-day" && settings.intensityMode !== "fixed") return errorResult("تنظیمات نامعتبر است", 400);
            settingsPatch.intensityMode = settings.intensityMode;
          }
          if (settings.fixedMax !== undefined) {
            const n = Number(settings.fixedMax);
            if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return errorResult("تنظیمات نامعتبر است", 400);
            settingsPatch.fixedMax = n;
          }
          if (Object.keys(settingsPatch).length > 0) patch.settings = settingsPatch;
        }
        if (patch.timezone === undefined && patch.settings === undefined) return errorResult("درخواست نامعتبر است", 400);
        const updated = runTx(() => {
          const row = patchUserCore(user.id, patch);
          if (row) bumpUserDashboards(user.id);
          return row;
        });
        if (!updated) return errorResult("کاربر پیدا نشد", 404);
        return jsonResult({ user: publicUser(updated), today: todayKeyIn(updated.timezone) });
      }
      case "tasks.list": {
        const user = authenticate(input);
        const date = new URL(input.url).searchParams.get("date");
        if (!isValidDate(date)) return errorResult("تاریخ نامعتبر است", 400);
        return jsonResult({ tasks: getTasksForDateCore(user.id, date) });
      }
      case "tasks.create": {
        const user = authenticate(input);
        const config = getConfig();
        const body = parseJsonBody(input);
        if (!body || typeof body !== "object" || Array.isArray(body)) return errorResult("درخواست نامعتبر است", 400);
        const raw = body as Record<string, unknown>;
        const title = typeof raw.title === "string" ? raw.title.trim() : "";
        if (!title || title.length > 200) return errorResult("عنوان تسک نامعتبر است", 400);
        if (raw.type !== "daily" && raw.type !== "once") return errorResult("نوع تسک نامعتبر است", 400);
        if (!isValidDate(raw.date)) return errorResult("تاریخ نامعتبر است", 400);
        const type = raw.type;
        const date = raw.date;
        const rawKey = (input.headers["idempotency-key"] ?? "").trim();
        if (rawKey && !/^[A-Za-z0-9_-]{8,64}$/.test(rawKey)) return errorResult("Idempotency-Key نامعتبر است", 400);
        const opId = rawKey || null;
        const requestHash = createHash("sha256").update(JSON.stringify({ title, type, date })).digest("hex");
        try {
          const result = runTx(() => {
            if (opId) {
              const existing = sqlite
                .prepare("SELECT request_hash, task_id FROM task_operations WHERE user_id = ? AND op_id = ?")
                .get(user.id, opId) as { request_hash: string; task_id: number | null } | undefined;
              if (existing) {
                if (existing.request_hash !== requestHash) return { conflict: true as const };
                const task = existing.task_id ? findTaskForUser(user.id, existing.task_id) : null;
                if (!task) return { missing: true as const };
                return { task, replayed: true as const };
              }
            }
            const task = createTaskCore(user.id, title, type, date, user.timezone, { enforceCaps: config.mode === "telegram" });
            if (opId) {
              sqlite
                .prepare("INSERT INTO task_operations (user_id, op_id, request_hash, task_id) VALUES (?, ?, ?, ?)")
                .run(user.id, opId, requestHash, task.id);
            }
            bumpUserDashboards(user.id);
            return { task, replayed: false as const };
          });
          if ("conflict" in result) return errorResult("این کلید عملیات با درخواست دیگری استفاده شده است", 409);
          if ("missing" in result) return errorResult("نتیجهٔ این عملیات دیگر موجود نیست", 409);
          return jsonResult({ task: result.task }, result.replayed ? 200 : 201);
        } catch (error) {
          if (error instanceof InvalidInputError) return errorResult(error.message, 400);
          if (error instanceof RateLimitedError) return errorResult("تعداد ساخت تسک در دقیقه زیاد است", 429, { "Retry-After": String(error.retryAfter) });
          if (error instanceof StorageLimitError) return errorResult("سقف تعداد تسک‌های حساب پر شده است", 429, { "Retry-After": "3600" });
          throw error;
        }
      }
      case "tasks.update":
      case "tasks.delete": {
        const user = authenticate(input);
        const id = parseTaskId(input.params?.id ?? new URL(input.url).pathname.split("/").filter(Boolean).pop());
        if (!id) return errorResult("تسک پیدا نشد", 404);
        if (kind === "tasks.update") {
          const body = parseJsonBody(input);
          if (!body || typeof body !== "object" || Array.isArray(body)) return errorResult("درخواست نامعتبر است", 400);
          const raw = body as Record<string, unknown>;
          const keys = Object.keys(raw);
          const hasTitle = "title" in raw;
          const hasCompletion = "date" in raw || "done" in raw;
          if (hasTitle && hasCompletion) return errorResult("بدنهٔ درخواست نمی‌تواند هم‌زمان عنوان و تکمیل باشد", 400);
          try {
            if (hasTitle) {
              if (keys.some((key) => key !== "title")) return errorResult("درخواست نامعتبر است", 400);
              const task = runTx(() => {
                const updated = updateTitleCore(user.id, id, raw.title as string);
                bumpUserDashboards(user.id);
                return updated;
              });
              return jsonResult({ ok: true, task });
            }
            if (!hasCompletion) return errorResult("درخواست نامعتبر است", 400);
            if (keys.some((key) => key !== "date" && key !== "done" && key !== "version")) return errorResult("درخواست نامعتبر است", 400);
            if (!isValidDate(raw.date) || typeof raw.done !== "boolean") return errorResult("درخواست نامعتبر است", 400);
            let expectedVersion: number | null = null;
            if (raw.version !== undefined) {
              const n = Number(raw.version);
              if (!Number.isInteger(n) || n < 0) return errorResult("نسخهٔ تسک نامعتبر است", 400);
              expectedVersion = n;
            }
            const result = runTx(() => {
              const changed = setCompletionCore(user.id, id, raw.date as string, raw.done as boolean, expectedVersion);
              if (changed.changed) bumpUserDashboards(user.id);
              return changed;
            });
            return jsonResult({ ok: true, changed: result.changed, version: result.version });
          } catch (error) {
            const response = taskErrorResult(error);
            if (response) return response;
            throw error;
          }
        }
        const sp = new URL(input.url).searchParams;
        const date = sp.get("date");
        const scopeRaw = sp.get("scope");
        if (!isValidDate(date)) return errorResult("تاریخ نامعتبر است", 400);
        if (scopeRaw !== null && scopeRaw !== "today" && scopeRaw !== "all") return errorResult("scope نامعتبر است", 400);
        const scope = scopeRaw === "all" ? "all" : "today";
        try {
          runTx(() => {
            deleteTaskCore(user.id, id, date, scope);
            bumpUserDashboards(user.id);
          });
        } catch (error) {
          const response = taskErrorResult(error);
          if (response) return response;
          throw error;
        }
        return jsonResult({ ok: true });
      }
      case "stats.get": {
        const user = authenticate(input);
        const sp = new URL(input.url).searchParams;
        const from = sp.get("from");
        const to = sp.get("to");
        if (!isValidDate(from) || !isValidDate(to) || from > to) return errorResult("بازه نامعتبر است", 400);
        if (countDaysInclusive(from, to) > MAX_STATS_DAYS) return errorResult("بازه بیش از ۸۰۰ روز است", 400);
        try {
          return jsonResult({ stats: getStatsCore(user.id, from, to) });
        } catch (error) {
          if (error instanceof RangeTooLongError) return errorResult("بازه بیش از ۸۰۰ روز است", 400);
          throw error;
        }
      }
      case "telegram.session":
        return handleTelegramSession(input);
      case "telegram.webhook":
        return handleTelegramWebhook(input);
      default:
        return errorResult("not found", 404);
    }
  } catch (error) {
    if (error instanceof ApiOperationError) return errorResult(error.message, error.status, error.headers);
    console.error("[api] operation failed:", kind, error instanceof Error ? error.message : error);
    return errorResult("temporarily unavailable", 500);
  }
}
