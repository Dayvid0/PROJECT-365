import { updateGoalSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { goalRepository } from "@/server/dal/goal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ goalId: string }> }
export async function GET(_req: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId } = await ctx.params; return Response.json({ goal: await goalRepository.get(user.id, goalId) }); }
  catch (error) { return routeErrorResponse(error); }
}
export async function PATCH(request: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId } = await ctx.params; const patch = await readJson(request, updateGoalSchema); return Response.json({ goal: await goalRepository.update(user.id, goalId, patch) }); }
  catch (error) { return routeErrorResponse(error); }
}
export async function DELETE(_req: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId } = await ctx.params; await goalRepository.delete(user.id, goalId); return Response.json({ ok: true }); }
  catch (error) { return routeErrorResponse(error); }
}
