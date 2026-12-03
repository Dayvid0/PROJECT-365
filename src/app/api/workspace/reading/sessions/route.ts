import { readingSessionUpsertSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, readingSessionUpsertSchema);
    const book = await workspaceRepository.upsertReadingSession(user.id, input);
    return Response.json({ book });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireSession();
    const url = new URL(request.url);
    const bookId = url.searchParams.get("bookId");
    const date = url.searchParams.get("date");
    if (!bookId || !date) throw new ValidationError("bookId and date are required.");
    const book = await workspaceRepository.deleteReadingSession(user.id, bookId, date);
    return Response.json({ book });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
