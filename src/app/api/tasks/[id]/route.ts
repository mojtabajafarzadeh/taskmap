import { db } from "@/db";
import { taskCompletions, taskExclusions, tasks } from "@/db/schema";
import { isValidDate } from "@/lib/tasks";
import { and, eq, gte } from "drizzle-orm";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function loadTask(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return null;
  const [task] = await db.select().from(tasks).where(eq(tasks.id, id));
  return task ?? null;
}

// تغییر وضعیت انجام‌شده برای یک روز
export async function PATCH(req: Request, ctx: Ctx) {
  const task = await loadTask(ctx);
  if (!task) return Response.json({ error: "تسک پیدا نشد" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (!isValidDate(body?.date) || typeof body?.done !== "boolean") {
    return Response.json({ error: "درخواست نامعتبر است" }, { status: 400 });
  }
  if (body.done) {
    await db
      .insert(taskCompletions)
      .values({ taskId: task.id, date: body.date })
      .onConflictDoNothing();
  } else {
    await db
      .delete(taskCompletions)
      .where(and(eq(taskCompletions.taskId, task.id), eq(taskCompletions.date, body.date)));
  }
  return Response.json({ ok: true });
}

// حذف: scope=today فقط همان روز | scope=all از آن روز به بعد (برای تسک‌های روزانه)
export async function DELETE(req: Request, ctx: Ctx) {
  const task = await loadTask(ctx);
  if (!task) return Response.json({ error: "تسک پیدا نشد" }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const date = sp.get("date");
  const scope = sp.get("scope") === "all" ? "all" : "today";
  if (!isValidDate(date)) return Response.json({ error: "تاریخ نامعتبر است" }, { status: 400 });

  if (task.type === "once") {
    await db.delete(tasks).where(eq(tasks.id, task.id));
    return Response.json({ ok: true });
  }

  if (scope === "today") {
    await db.insert(taskExclusions).values({ taskId: task.id, date }).onConflictDoNothing();
    await db
      .delete(taskCompletions)
      .where(and(eq(taskCompletions.taskId, task.id), eq(taskCompletions.date, date)));
    return Response.json({ ok: true });
  }

  // all: از این روز به بعد دیگر ساخته نشود
  if (date <= task.startDate) {
    await db.delete(tasks).where(eq(tasks.id, task.id));
  } else {
    await db.update(tasks).set({ endDate: date }).where(eq(tasks.id, task.id));
    // تاریخچه گذشته حفظ می‌شود؛ فقط تکمیل‌های این روز و بعد پاک می‌شوند
    await db
      .delete(taskCompletions)
      .where(and(eq(taskCompletions.taskId, task.id), gte(taskCompletions.date, date)));
  }
  return Response.json({ ok: true });
}
