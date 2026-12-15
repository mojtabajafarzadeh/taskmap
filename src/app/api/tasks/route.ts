import { db } from "@/db";
import { tasks } from "@/db/schema";
import { getTasksForDate, isValidDate } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (!isValidDate(date)) return Response.json({ error: "تاریخ نامعتبر است" }, { status: 400 });
  return Response.json({ tasks: await getTasksForDate(date) });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const type = body?.type === "daily" ? "daily" : "once";
  if (!title || title.length > 200) {
    return Response.json({ error: "عنوان تسک نامعتبر است" }, { status: 400 });
  }
  if (!isValidDate(body?.date)) {
    return Response.json({ error: "تاریخ نامعتبر است" }, { status: 400 });
  }
  // یک تسک روزانه از روز ساخت به جلو تکرار می‌شود، نه از روز انتخاب‌شده
  // در تقویم؛ وگرنه افزودن آن روی یک روز گذشته کل آینده را رنگ می‌کند.
  const today = new Date().toISOString().slice(0, 10);
  const startDate = type === "daily" && body.date < today ? today : body.date;
  const [row] = await db
    .insert(tasks)
    .values({ title, type, startDate })
    .returning();
  return Response.json({ task: row }, { status: 201 });
}
