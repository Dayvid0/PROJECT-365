import { requireSession } from "@/server/dal/auth-guard";
import { newYearRepository } from "@/server/dal/new-year-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";
import { runWithServerTiming, timed } from "@/server/timing";

export const dynamic = "force-dynamic";

async function GETImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireSession());
    assertExpectedWorkspace(request, user.id);
    const campaign = await timed("db:getNewYearCampaign", () =>
      newYearRepository.getCampaignOverview(user.id)
    );
    return workspaceJson(user.id, campaign);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const GET = runWithServerTiming(GETImpl);
