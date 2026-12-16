import { runApiRoute } from "@/lib/api-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return runApiRoute("tasks.update", req, 16384, { id });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return runApiRoute("tasks.delete", req, 0, { id });
}
