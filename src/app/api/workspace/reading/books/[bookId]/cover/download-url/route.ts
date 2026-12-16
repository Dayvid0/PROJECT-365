import { requireSession } from "@/server/dal/auth-guard";
import { DalError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { signCoverDownloadUrl } from "@/server/reading/pdf-storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function GET(_: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const book = await workspaceRepository.getReadingBookDetail(user.id, bookId);
    if (!book.coverKey) {
      throw new DalError(
        "No synced cover for this book yet. The cover syncs automatically with the PDF.",
        "COVER_NOT_SYNCED",
        404,
      );
    }
    const url = await signCoverDownloadUrl(book.coverKey);
    return Response.json({ url, uploadedAt: book.coverUploadedAt });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
