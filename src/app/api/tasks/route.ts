import { createHash } from "node:crypto";
import { sqlite } from "@/db";
import { getConfig } from "@/lib/config";
import { isValidDate } from "@/lib/dates";
import { errorJson, InvalidJsonError, json, PayloadTooLargeError, readJsonLimited } from "@/lib/http";
import { requireApiUser } from "@/lib/session";
import {
  createTaskCore,
  findTaskForUser,
  getTasksForDateCore,
  InvalidInputError,
  RateLimitedError,
  StorageLimitError,
} from "@/lib/task-core";
import { bumpUserDashboards } from "@/lib/telegram/state";
import { runTx } from "@/lib/tx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const date = new URL(req.url).searchParams.get("date");
  if (!isValidDate(date)) return errorJson("تاریخ نامعتبر است", 400);
  return json({ tasks: getTasksForDateCore(auth.user.id, date) });
}

export async function POST(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const config = getConfig();

  let body: unknown;
  try {
    body = await readJsonLimited(req, 16384);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return errorJson("payload too large", 413);
    if (error instanceof InvalidJsonError) return errorJson("invalid json", 400);
    throw error;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorJson("درخواست نامعتبر است", 400);
  }
  const input = body as Record<string, unknown>;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 200) return errorJson("عنوان تسک نامعتبر است", 400);
  if (input.type !== "daily" && input.type !== "once") {
    return errorJson("نوع تسک نامعتبر است", 400);
  }
  if (!isValidDate(input.date)) return errorJson("تاریخ نامعتبر است", 400);
  const type = input.type;
  const date = input.date;

  const rawKey = req.headers.get("idempotency-key")?.trim() ?? "";
  if (rawKey && !/^[A-Za-z0-9_-]{8,64}$/.test(rawKey)) {
    return errorJson("Idempotency-Key نامعتبر است", 400);
  }
  const opId = rawKey || null;
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ title, type, date }))
    .digest("hex");

  try {
    const result = runTx(() => {
      if (opId) {
        const existing = sqlite
          .prepare(
            "SELECT request_hash, task_id FROM task_operations WHERE user_id = ? AND op_id = ?",
          )
          .get(user.id, opId) as { request_hash: string; task_id: number | null } | undefined;
        if (existing) {
          if (existing.request_hash !== requestHash) return { conflict: true as const };
          const task = existing.task_id ? findTaskForUser(user.id, existing.task_id) : null;
          if (!task) return { missing: true as const };
          return { task, replayed: true as const };
        }
      }

      const task = createTaskCore(user.id, title, type, date, user.timezone, {
        enforceCaps: config.mode === "telegram",
      });
      if (opId) {
        sqlite
          .prepare(
            "INSERT INTO task_operations (user_id, op_id, request_hash, task_id) VALUES (?, ?, ?, ?)",
          )
          .run(user.id, opId, requestHash, task.id);
      }
      bumpUserDashboards(user.id);
      return { task, replayed: false as const };
    });

    if ("conflict" in result) {
      return errorJson("این کلید عملیات با درخواست دیگری استفاده شده است", 409);
    }
    if ("missing" in result) {
      return errorJson("نتیجهٔ این عملیات دیگر موجود نیست", 409);
    }
    return json({ task: result.task }, result.replayed ? 200 : 201);
  } catch (error) {
    if (error instanceof InvalidInputError) return errorJson(error.message, 400);
    if (error instanceof RateLimitedError) {
      return new Response(JSON.stringify({ error: "تعداد ساخت تسک در دقیقه زیاد است" }), {
        status: 429,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "private, no-store",
          "Retry-After": String(error.retryAfter),
        },
      });
    }
    if (error instanceof StorageLimitError) {
      return new Response(JSON.stringify({ error: "سقف تعداد تسک‌های حساب پر شده است" }), {
        status: 429,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "private, no-store",
          "Retry-After": "3600",
        },
      });
    }
    throw error;
  }
}
