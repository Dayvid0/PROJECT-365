import { after } from "next/server";
import { onboardingModeSchema } from "@/domain/validation";
import { recordAction } from "@/server/platform-usage/collection";
import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const { mode, weekStartsOn } = await readJson(request, onboardingModeSchema);
    const { habits, newlyCompleted } = await workspaceRepository.completeOnboarding(
      user.id,
      mode,
      weekStartsOn
    );
    if (newlyCompleted) after(() => recordAction(request, "onboarding_completed"));
    return Response.json({ habits });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
