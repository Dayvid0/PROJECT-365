import { updateFinanceSubscriptionSchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const { id } = await context.params;
    const patch = await readJson(request, updateFinanceSubscriptionSchema);
    return Response.json({ subscription: await financeRepository.updateSubscription(user.id, id, patch) });
  } catch (error) { return routeErrorResponse(error); }
}

export async function DELETE(_request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const { id } = await context.params;
    await financeRepository.deleteSubscription(user.id, id);
    return Response.json({ ok: true });
  } catch (error) { return routeErrorResponse(error); }
}
