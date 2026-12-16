import { isValidDate } from "@/lib/dates";
import { errorJson, InvalidJsonError, json, PayloadTooLargeError, readJsonLimited } from "@/lib/http";
import { requireApiUser } from "@/lib/session";
import {
  deleteTaskCore,
  InvalidInputError,
  setCompletionCore,
  TaskNotFoundError,
  TaskNotOnDateError,
  updateTitleCore,
  VersionConflictError,
} from "@/lib/task-core";
import { bumpUserDashboards } from "@/lib/telegram/state";
import { runTx } from "@/lib/tx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

function parseTaskId(raw: string) {
  if (!/^\d{1,12}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function taskErrorResponse(error: unknown) {
  if (error instanceof TaskNotFoundError) return errorJson("تسک پیدا نشد", 404);
  if (error instanceof TaskNotOnDateError) return errorJson("این تسک در این روز وجود ندارد", 404);
  if (error instanceof InvalidInputError) return errorJson(error.message, 400);
  if (error instanceof VersionConflictError) {
    return errorJson("این تسک از دستگاه دیگری تغییر کرد؛ تازه شد", 409);
  }
  return null;
}

// PATCH: {title} برای ویرایش عنوان یا {date, done, version?} برای تکمیل؛ بدنهٔ ترکیبی رد می‌شود.
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const id = parseTaskId((await ctx.params).id);
  if (!id) return errorJson("تسک پیدا نشد", 404);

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
  const keys = Object.keys(input);
  const hasTitle = "title" in input;
  const hasCompletion = "date" in input || "done" in input;

  if (hasTitle && hasCompletion) {
    return errorJson("بدنهٔ درخواست نمی‌تواند هم‌زمان عنوان و تکمیل باشد", 400);
  }

  try {
    if (hasTitle) {
      if (keys.some((key) => key !== "title")) {
        return errorJson("درخواست نامعتبر است", 400);
      }
      const task = runTx(() => {
        const updated = updateTitleCore(user.id, id, input.title as string);
        bumpUserDashboards(user.id);
        return updated;
      });
      return json({ ok: true, task });
    }

    if (!hasCompletion) return errorJson("درخواست نامعتبر است", 400);
    if (keys.some((key) => key !== "date" && key !== "done" && key !== "version")) {
      return errorJson("درخواست نامعتبر است", 400);
    }
    if (!isValidDate(input.date) || typeof input.done !== "boolean") {
      return errorJson("درخواست نامعتبر است", 400);
    }
    let expectedVersion: number | null = null;
    if (input.version !== undefined) {
      const n = Number(input.version);
      if (!Number.isInteger(n) || n < 0) return errorJson("نسخهٔ تسک نامعتبر است", 400);
      expectedVersion = n;
    }

    const result = runTx(() => {
      const changed = setCompletionCore(
        user.id,
        id,
        input.date as string,
        input.done as boolean,
        expectedVersion,
      );
      if (changed.changed) bumpUserDashboards(user.id);
      return changed;
    });
    return json({ ok: true, changed: result.changed, version: result.version });
  } catch (error) {
    const response = taskErrorResponse(error);
    if (response) return response;
    throw error;
  }
}

// DELETE: scope=today فقط همان روز | scope=all از آن روز به بعد (برای تسک‌های روزانه)
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const id = parseTaskId((await ctx.params).id);
  if (!id) return errorJson("تسک پیدا نشد", 404);

  const sp = new URL(req.url).searchParams;
  const date = sp.get("date");
  const scopeRaw = sp.get("scope");
  if (!isValidDate(date)) return errorJson("تاریخ نامعتبر است", 400);
  if (scopeRaw !== null && scopeRaw !== "today" && scopeRaw !== "all") {
    return errorJson("scope نامعتبر است", 400);
  }
  const scope = scopeRaw === "all" ? "all" : "today";

  try {
    runTx(() => {
      deleteTaskCore(user.id, id, date, scope);
      bumpUserDashboards(user.id);
    });
  } catch (error) {
    const response = taskErrorResponse(error);
    if (response) return response;
    throw error;
  }
  return json({ ok: true });
}
