import { isValidTimeZone, todayKeyIn } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import { moveDashboardsFromDate } from "@/lib/telegram/state";
import { scheduleDashboardRefresh } from "@/lib/telegram/notify";
import {
  parseSettings,
  publicUser,
  updateUser,
  type TaskSettings,
} from "@/lib/users";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  return Response.json({
    user: publicUser(user),
    today: todayKeyIn(user.timezone),
  });
}

export async function PATCH(req: Request) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return Response.json({ error: "درخواست نامعتبر است" }, { status: 400 });
  }

  const patch: { timezone?: string; settings?: TaskSettings } = {};

  if (body.timezone !== undefined) {
    if (!isValidTimeZone(body.timezone)) {
      return Response.json({ error: "منطقهٔ زمانی نامعتبر است" }, { status: 400 });
    }
    patch.timezone = body.timezone;
  }

  if (body.settings !== undefined) {
    if (!body.settings || typeof body.settings !== "object") {
      return Response.json({ error: "تنظیمات نامعتبر است" }, { status: 400 });
    }
    const next = parseSettings(user.settings);
    if (body.settings.intensityMode !== undefined) {
      if (body.settings.intensityMode !== "per-day" && body.settings.intensityMode !== "fixed") {
        return Response.json({ error: "تنظیمات نامعتبر است" }, { status: 400 });
      }
      next.intensityMode = body.settings.intensityMode;
    }
    if (body.settings.fixedMax !== undefined) {
      const n = Number(body.settings.fixedMax);
      if (!Number.isInteger(n) || n < 1 || n > 1_000_000) {
        return Response.json({ error: "تنظیمات نامعتبر است" }, { status: 400 });
      }
      next.fixedMax = n;
    }
    patch.settings = next;
  }

  if (patch.timezone === undefined && patch.settings === undefined) {
    return Response.json({ error: "درخواست نامعتبر است" }, { status: 400 });
  }

  const oldToday = todayKeyIn(user.timezone);
  const updated = await updateUser(user.id, patch);
  if (!updated) {
    return Response.json({ error: "کاربر پیدا نشد" }, { status: 404 });
  }
  const newToday = todayKeyIn(updated.timezone);
  if (oldToday !== newToday) {
    await moveDashboardsFromDate(user.id, oldToday, newToday);
  }

  void scheduleDashboardRefresh(user.id).catch((error) =>
    console.error("[telegram] refresh failed:", error instanceof Error ? error.message : error),
  );

  return Response.json({
    user: publicUser(updated),
    today: newToday,
  });
}
