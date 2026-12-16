import { isValidTimeZone, todayKeyIn } from "@/lib/dates";
import { errorJson, InvalidJsonError, json, PayloadTooLargeError, readJsonLimited } from "@/lib/http";
import { requireApiUser } from "@/lib/session";
import { bumpUserDashboards } from "@/lib/telegram/state";
import { runTx } from "@/lib/tx";
import { patchUserCore, publicUser, type TaskSettings } from "@/lib/user-core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  return json({
    user: publicUser(user),
    today: todayKeyIn(user.timezone),
  });
}

export async function PATCH(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const user = auth.user;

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

  const patch: { timezone?: string; settings?: Partial<TaskSettings> } = {};
  if (input.timezone !== undefined) {
    if (!isValidTimeZone(input.timezone)) {
      return errorJson("منطقهٔ زمانی نامعتبر است", 400);
    }
    patch.timezone = input.timezone;
  }

  if (input.settings !== undefined) {
    if (!input.settings || typeof input.settings !== "object" || Array.isArray(input.settings)) {
      return errorJson("تنظیمات نامعتبر است", 400);
    }
    const settings = input.settings as Record<string, unknown>;
    const settingsPatch: Partial<TaskSettings> = {};
    if (settings.intensityMode !== undefined) {
      if (settings.intensityMode !== "per-day" && settings.intensityMode !== "fixed") {
        return errorJson("تنظیمات نامعتبر است", 400);
      }
      settingsPatch.intensityMode = settings.intensityMode;
    }
    if (settings.fixedMax !== undefined) {
      const n = Number(settings.fixedMax);
      if (!Number.isInteger(n) || n < 1 || n > 1_000_000) {
        return errorJson("تنظیمات نامعتبر است", 400);
      }
      settingsPatch.fixedMax = n;
    }
    if (Object.keys(settingsPatch).length > 0) patch.settings = settingsPatch;
  }

  if (patch.timezone === undefined && patch.settings === undefined) {
    return errorJson("درخواست نامعتبر است", 400);
  }

  const updated = runTx(() => {
    const row = patchUserCore(user.id, patch);
    if (row) bumpUserDashboards(user.id);
    return row;
  });
  if (!updated) return errorJson("کاربر پیدا نشد", 404);

  return json({
    user: publicUser(updated),
    today: todayKeyIn(updated.timezone),
  });
}
