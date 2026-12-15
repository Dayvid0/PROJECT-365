import { z } from "zod";
import { requireSession } from "@/server/dal/auth-guard";
import { getYearInReview } from "@/server/dal/year-review-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
});

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    assertExpectedWorkspace(request, user.id);
    const { year } = querySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries())
    );
    const resolvedYear = year ?? new Date().getUTCFullYear();
    const review = await getYearInReview(user.id, resolvedYear);
    return workspaceJson(user.id, { review });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
