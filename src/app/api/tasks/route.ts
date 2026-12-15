import { isValidDate } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import { createTask, getTasksForDate, InvalidInputError } from "@/lib/tasks";
import { scheduleDashboardRefresh } from "@/lib/telegram/notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  const date = new URL(req.url).searchParams.get("date");
  if (!isValidDate(date)) {
    return Response.json({ error: "تاریخ نامعتبر است" }, { status: 400 });
  }
  return Response.json({ tasks: await getTasksForDate(user.id, date) });
}

export async function POST(req: Request) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const type = body?.type === "daily" ? "daily" : "once";
  if (!title || title.length > 200) {
    return Response.json({ error: "عنوان تسک نامعتبر است" }, { status: 400 });
  }
  if (!isValidDate(body?.date)) {
    return Response.json({ error: "تاریخ نامعتبر است" }, { status: 400 });
  }
  try {
    // «امروز» با منطقهٔ زمانی ذخیره‌شدهٔ کاربر حساب می‌شود، نه UTC سرور.
    const task = await createTask(user.id, title, type, body.date, user.timezone);
    void scheduleDashboardRefresh(user.id).catch((error) =>
      console.error("[telegram] refresh failed:", error instanceof Error ? error.message : error),
    );
    return Response.json({ task }, { status: 201 });
  } catch (error) {
    if (error instanceof InvalidInputError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
