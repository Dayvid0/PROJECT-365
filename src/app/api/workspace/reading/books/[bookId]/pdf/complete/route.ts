import { completeReadingPdfUploadSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { bookPdfKey, headBookPdf, verifyPdfMagic } from "@/server/reading/pdf-storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const { sizeBytes } = await readJson(request, completeReadingPdfUploadSchema);
    await workspaceRepository.getReadingBookDetail(user.id, bookId);
    const key = bookPdfKey(user.id, bookId);
    const head = await headBookPdf(key);
    if (head.sizeBytes !== sizeBytes) {
      throw new ValidationError(
        `Uploaded PDF size doesn't match (${head.sizeBytes} bytes stored, ${sizeBytes} declared). Please upload it again.`,
      );
    }
    if (!(await verifyPdfMagic(key))) {
      throw new ValidationError("The uploaded file isn't a real PDF (header check failed). Please upload a PDF file.");
    }
    const book = await workspaceRepository.attachReadingPdf(user.id, bookId, key, sizeBytes);
    return Response.json({ book });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
