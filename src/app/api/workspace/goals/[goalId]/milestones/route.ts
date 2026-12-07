import { createGoalMilestoneSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { goalRepository } from "@/server/dal/goal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ goalId: string }> }
export async function POST(request: Request, ctx: Ctx) {
  try { const { user } = await requireSession(); const { goalId } = await ctx.params; const input = await readJson(request, createGoalMilestoneSchema); return Response.json({ milestone: await goalRepository.addMilestone(user.id, goalId, input) }, { status: 201 }); }
  catch (error) { return routeErrorResponse(error); }
}
