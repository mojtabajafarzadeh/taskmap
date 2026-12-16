import { runApiRoute } from "@/lib/api-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  return runApiRoute("me.get", req, 0);
}

export async function PATCH(req: Request) {
  return runApiRoute("me.patch", req, 16384);
}
