import { signReadingPdfUploadSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { bookPdfKey, signPdfUploadUrl } from "@/server/reading/pdf-storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const { sizeBytes } = await readJson(request, signReadingPdfUploadSchema);
    // Ownership + existence (404 for other users' books, matching existing semantics).
    await workspaceRepository.getReadingBookDetail(user.id, bookId);
    const key = bookPdfKey(user.id, bookId);
    const url = await signPdfUploadUrl(key, sizeBytes);
    return Response.json({ url, key, expiresIn: 900 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
