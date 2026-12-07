import { updateGoalMilestoneSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { goalRepository } from "@/server/dal/goal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ goalId: string; milestoneId: string }> }
export async function PATCH(request: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId, milestoneId } = await ctx.params; const patch = await readJson(request, updateGoalMilestoneSchema); return Response.json({ milestone: await goalRepository.updateMilestone(user.id, goalId, milestoneId, patch) }); }
  catch (error) { return routeErrorResponse(error); }
}
export async function DELETE(_req: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId, milestoneId } = await ctx.params; await goalRepository.deleteMilestone(user.id, goalId, milestoneId); return Response.json({ ok: true }); }
  catch (error) { return routeErrorResponse(error); }
}
