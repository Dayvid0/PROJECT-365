import { requireSession } from "@/server/dal/auth-guard";
import { insightsRepository } from "@/server/dal/insights-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ insights: await insightsRepository.get(user.id) });
  } catch (error) { return routeErrorResponse(error); }
}
