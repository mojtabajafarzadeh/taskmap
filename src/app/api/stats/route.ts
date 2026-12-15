import { countDaysInclusive, isValidDate } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import { getStats, MAX_STATS_DAYS, RangeTooLongError } from "@/lib/tasks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const user = await requireUser(req);
  if (!user) {
    return Response.json({ error: "احراز هویت تلگرام نامعتبر است" }, { status: 401 });
  }
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from");
  const to = sp.get("to");
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return Response.json({ error: "بازه نامعتبر است" }, { status: 400 });
  }
  if (countDaysInclusive(from, to) > MAX_STATS_DAYS) {
    return Response.json({ error: "بازه بیش از ۸۰۰ روز است" }, { status: 400 });
  }
  try {
    return Response.json({ stats: await getStats(user.id, from, to) });
  } catch (error) {
    if (error instanceof RangeTooLongError) {
      return Response.json({ error: "بازه بیش از ۸۰۰ روز است" }, { status: 400 });
    }
    throw error;
  }
}
