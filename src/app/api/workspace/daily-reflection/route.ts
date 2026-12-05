import { dailyReflectionUpsertSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const url = new URL(request.url);
    const date = url.searchParams.get("date");
    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new ValidationError("A valid date query parameter is required.");
      }
      const reflection = await workspaceRepository.getDailyReflection(user.id, date);
      return Response.json({ reflection });
    }

    const rawLimit = url.searchParams.get("limit");
    const parsedLimit = rawLimit ? Number(rawLimit) : 30;
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, Math.floor(parsedLimit))) : 30;
    const reflections = await workspaceRepository.listDailyReflections(user.id, limit);
    return Response.json({ reflections });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, dailyReflectionUpsertSchema);
    const reflection = await workspaceRepository.upsertDailyReflection(user.id, input);
    return Response.json({ reflection });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
