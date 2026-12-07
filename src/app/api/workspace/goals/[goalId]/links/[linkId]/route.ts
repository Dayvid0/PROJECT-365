import { requireSession } from "@/server/dal/auth-guard";
import { goalRepository } from "@/server/dal/goal-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ goalId: string; linkId: string }> }
export async function DELETE(_req: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId, linkId } = await ctx.params; await goalRepository.deleteLink(user.id, goalId, linkId); return Response.json({ ok: true }); }
  catch (error) { return routeErrorResponse(error); }
}
