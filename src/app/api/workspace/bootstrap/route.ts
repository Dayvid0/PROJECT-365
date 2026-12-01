import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    assertExpectedWorkspace(request, user.id);
    return workspaceJson(user.id, await workspaceRepository.getBootstrap(user.id));
  } catch (error) {
    return routeErrorResponse(error);
  }
}
