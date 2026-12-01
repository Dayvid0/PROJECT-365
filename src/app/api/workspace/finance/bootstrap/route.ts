import { financeBootstrapQuerySchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    assertExpectedWorkspace(request, user.id);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const { period, month } = financeBootstrapQuerySchema.parse(query);
    return workspaceJson(user.id, await financeRepository.getBootstrap(user.id, period, month));
  } catch (error) {
    return routeErrorResponse(error);
  }
}
