import { completeReadingCoverUploadSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { bookCoverKey, headCover, verifyCoverMagic } from "@/server/reading/pdf-storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const { sizeBytes, contentType } = await readJson(request, completeReadingCoverUploadSchema);
    await workspaceRepository.getReadingBookDetail(user.id, bookId);
    const key = bookCoverKey(user.id, bookId);
    const head = await headCover(key);
    if (head.sizeBytes !== sizeBytes) {
      throw new ValidationError(
        `Uploaded cover size doesn't match (${head.sizeBytes} bytes stored, ${sizeBytes} declared). Please upload it again.`,
      );
    }
    if (!(await verifyCoverMagic(key, contentType))) {
      throw new ValidationError("The uploaded file isn't a real cover image (header check failed). Please upload an image file.");
    }
    const book = await workspaceRepository.attachReadingCover(user.id, bookId, key);
    return Response.json({ book });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
