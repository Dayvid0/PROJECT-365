import { overviewQuerySchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { overviewRepository } from "@/server/dal/overview-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const query = overviewQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const date = query.date ?? new Date().toISOString().slice(0, 10);
    const overview = await overviewRepository.get(user.id, date);
    return Response.json(overview);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
