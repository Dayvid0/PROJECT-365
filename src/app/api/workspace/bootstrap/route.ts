import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";
import { runWithServerTiming, timed } from "@/server/timing";

export const dynamic = "force-dynamic";

async function GETImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireSession());
    assertExpectedWorkspace(request, user.id);
    return workspaceJson(user.id, await timed("db:getBootstrap", () => workspaceRepository.getBootstrap(user.id)));
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const GET = runWithServerTiming(GETImpl);
