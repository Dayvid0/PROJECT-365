import { z } from "zod";
import { requireSession } from "@/server/dal/auth-guard";
import { newYearRepository } from "@/server/dal/new-year-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

const respondSchema = z.object({
  choice: z.enum(["primary", "later"]),
});

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    assertExpectedWorkspace(request, user.id);
    const { choice } = await readJson(request, respondSchema);
    const campaign = await newYearRepository.respondToCampaign(user.id, choice);
    return workspaceJson(user.id, campaign);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
