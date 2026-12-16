import { runApiRoute } from "@/lib/api-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  return runApiRoute("telegram.webhook", req, 256 * 1024);
}
