import { readingBookPatchSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function GET(_: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const book = await workspaceRepository.getReadingBookDetail(user.id, bookId);
    return Response.json({ book });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const patch = await readJson(request, readingBookPatchSchema);
    const book = await workspaceRepository.updateReadingBook(user.id, bookId, patch);
    return Response.json({ book });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(_: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    if (!bookId) throw new ValidationError("Book id is required.");
    await workspaceRepository.deleteReadingBook(user.id, bookId);
    return Response.json({ deleted: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
