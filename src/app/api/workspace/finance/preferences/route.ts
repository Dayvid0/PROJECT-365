import { updateFinancePreferencesSchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ preferences: await financeRepository.getPreferences(user.id) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user } = await requireSession();
    const patch = await readJson(request, updateFinancePreferencesSchema);
    return Response.json({ preferences: await financeRepository.updatePreferences(user.id, patch) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
