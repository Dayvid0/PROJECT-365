import { signReadingCoverUploadSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { bookCoverKey, signCoverUploadUrl } from "@/server/reading/pdf-storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ bookId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { bookId } = await context.params;
    const { sizeBytes, contentType } = await readJson(request, signReadingCoverUploadSchema);
    await workspaceRepository.getReadingBookDetail(user.id, bookId);
    const key = bookCoverKey(user.id, bookId);
    const url = await signCoverUploadUrl(key, sizeBytes, contentType);
    return Response.json({ url, key, expiresIn: 900 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
