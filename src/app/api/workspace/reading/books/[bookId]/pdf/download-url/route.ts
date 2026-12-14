import { requireSession } from "@/server/dal/auth-guard";
import { DalError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { signPdfDownloadUrl } from "@/server/reading/pdf-storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function GET(_: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const book = await workspaceRepository.getReadingBookDetail(user.id, bookId);
    if (!book.pdfKey) {
      throw new DalError(
        "No synced PDF for this book yet. Upload the PDF on any device to sync it everywhere.",
        "PDF_NOT_SYNCED",
        404,
      );
    }
    const url = await signPdfDownloadUrl(book.pdfKey);
    return Response.json({ url, sizeBytes: book.pdfSizeBytes, uploadedAt: book.pdfUploadedAt });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
