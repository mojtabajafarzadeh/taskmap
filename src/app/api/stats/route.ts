import { getStats, isValidDate } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from");
  const to = sp.get("to");
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return Response.json({ error: "بازه نامعتبر است" }, { status: 400 });
  }
  return Response.json({ stats: await getStats(from, to) });
}
