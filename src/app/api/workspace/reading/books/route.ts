import { readingBookSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    const books = await workspaceRepository.listReadingBooks(user.id);
    return Response.json({ books });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, readingBookSchema);
    const book = await workspaceRepository.createReadingBook(user.id, input);
    return Response.json({ book }, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
