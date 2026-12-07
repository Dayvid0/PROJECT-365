import { createGoalSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { goalRepository } from "@/server/dal/goal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
export async function GET() {
  try { const { user } = await requireSession(); return Response.json({ goals: await goalRepository.list(user.id) }); }
  catch (error) { return routeErrorResponse(error); }
}
export async function POST(request: Request) {
  try { const { user } = await requireSession(); const input = await readJson(request, createGoalSchema); return Response.json({ goal: await goalRepository.create(user.id, input) }, { status: 201 }); }
  catch (error) { return routeErrorResponse(error); }
}
