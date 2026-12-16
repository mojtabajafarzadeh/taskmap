import { runApiRoute } from "@/lib/api-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  return runApiRoute("tasks.list", req, 0);
}

export async function POST(req: Request) {
  return runApiRoute("tasks.create", req, 16384);
}
