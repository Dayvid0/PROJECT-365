import { circleChallengeParticipationSchema } from "@/domain/validation";
import { requireLiveSession } from "@/server/dal/auth-guard";
import { circleRepository } from "@/server/dal/circle-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ circleId: string; challengeId: string }>;
}

/** Joining is private by default; an optional alias opts this join into standings. */
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { circleId, challengeId } = await context.params;
    const input = await readJson(request, circleChallengeParticipationSchema);
    return workspaceJson(user.id, {
      challenge: await circleRepository.setCircleChallengeParticipation(
        user.id,
        circleId,
        challengeId,
        input
      ),
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
