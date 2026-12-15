import { isValidDate } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import {
  deleteTask,
  InvalidInputError,
  setCompletion,
  TaskNotFoundError,
  TaskNotOnDateError,
} from "@/lib/tasks";
import { scheduleDashboardRefresh } from "@/lib/telegram/notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

function parseTaskId(raw: string) {
  if (!/^\d{1,12}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function taskErrorResponse(error: unknown) {
  if (error instanceof TaskNotFoundError) {
    return Response.json({ error: "تسک پیدا نشد" }, { status: 404 });
  }
  if (error instanceof TaskNotOnDateError) {
    return Response.json({ error: "این تسک در این روز وجود ندارد" }, { status: 404 });
  }
  if (error instanceof InvalidInputError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  return null;
}

// تغییر وضعیت انجام‌شده برای یک روز
export async function PATCH(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  const id = parseTaskId((await ctx.params).id);
  if (!id) return Response.json({ error: "تسک پیدا نشد" }, { status: 404 });

  const body = await req.json().catch(() => null);
  if (!isValidDate(body?.date) || typeof body?.done !== "boolean") {
    return Response.json({ error: "درخواست نامعتبر است" }, { status: 400 });
  }

  try {
    await setCompletion(user.id, id, body.date, body.done);
  } catch (error) {
    const response = taskErrorResponse(error);
    if (response) return response;
    throw error;
  }
  void scheduleDashboardRefresh(user.id).catch((error) =>
    console.error("[telegram] refresh failed:", error instanceof Error ? error.message : error),
  );
  return Response.json({ ok: true });
}

// حذف: scope=today فقط همان روز | scope=all از آن روز به بعد (برای تسک‌های روزانه)
export async function DELETE(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  const id = parseTaskId((await ctx.params).id);
  if (!id) return Response.json({ error: "تسک پیدا نشد" }, { status: 404 });

  const sp = new URL(req.url).searchParams;
  const date = sp.get("date");
  const scope = sp.get("scope") === "all" ? "all" : "today";
  if (!isValidDate(date)) {
    return Response.json({ error: "تاریخ نامعتبر است" }, { status: 400 });
  }

  try {
    await deleteTask(user.id, id, date, scope);
  } catch (error) {
    const response = taskErrorResponse(error);
    if (response) return response;
    throw error;
  }
  void scheduleDashboardRefresh(user.id).catch((error) =>
    console.error("[telegram] refresh failed:", error instanceof Error ? error.message : error),
  );
  return Response.json({ ok: true });
}
