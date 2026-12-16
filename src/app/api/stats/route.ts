import { runApiRoute } from "@/lib/api-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  return runApiRoute("stats.get", req, 0);
}
