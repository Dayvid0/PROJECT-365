import { partnerReportPublishSchema, partnerReportQuerySchema } from "@/domain/validation";
import { requireLiveSession } from "@/server/dal/auth-guard";
import { partnerReportRepository } from "@/server/dal/partner-report-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { partnerId, week } = partnerReportQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return workspaceJson(user.id, await partnerReportRepository.getWeek(user.id, partnerId, user.timezone ?? "UTC", week));
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { recipientId, weekStart } = await readJson(request, partnerReportPublishSchema);
    const report = await partnerReportRepository.publish(user.id, recipientId, user.timezone ?? "UTC", weekStart);
    return workspaceJson(user.id, { report });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
