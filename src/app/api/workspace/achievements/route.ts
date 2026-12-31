import { requireSession } from "@/server/dal/auth-guard";
import { achievementRepository } from "@/server/dal/achievement-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";
import { runWithServerTiming, timed } from "@/server/timing";

export const dynamic = "force-dynamic";

async function GETImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireSession());
    assertExpectedWorkspace(request, user.id);
    const overview = await timed("db:getAchievementsOverview", () =>
      achievementRepository.getAchievementsOverview(user.id)
    );
    return workspaceJson(user.id, overview);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const GET = runWithServerTiming(GETImpl);
