import { countDaysInclusive, isValidDate } from "@/lib/dates";
import { errorJson, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";
import { MAX_STATS_DAYS, RangeTooLongError } from "@/lib/task-types";
import { getStatsCore } from "@/lib/task-core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from");
  const to = sp.get("to");
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return errorJson("بازه نامعتبر است", 400);
  }
  if (countDaysInclusive(from, to) > MAX_STATS_DAYS) {
    return errorJson("بازه بیش از ۸۰۰ روز است", 400);
  }
  try {
    return json({ stats: getStatsCore(auth.user.id, from, to) });
  } catch (error) {
    if (error instanceof RangeTooLongError) {
      return errorJson("بازه بیش از ۸۰۰ روز است", 400);
    }
    throw error;
  }
}
