import { plannerQuerySchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { plannerRepository } from "@/server/dal/planner-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const query = plannerQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const projection = await plannerRepository.getRange(user.id, {
      from: query.from,
      to: query.to,
      includeCancelled: query.includeCancelled === "1",
      includeHabits: query.includeHabits !== "0",
    });
    return Response.json(projection);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
