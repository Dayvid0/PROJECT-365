import { readingNoteSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, readingNoteSchema);
    const note = await workspaceRepository.createReadingNote(user.id, input);
    return Response.json({ note }, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireSession();
    const url = new URL(request.url);
    const bookId = url.searchParams.get("bookId");
    const noteId = url.searchParams.get("noteId");
    if (!bookId || !noteId) throw new ValidationError("bookId and noteId are required.");
    await workspaceRepository.deleteReadingNote(user.id, bookId, noteId);
    return Response.json({ deleted: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
