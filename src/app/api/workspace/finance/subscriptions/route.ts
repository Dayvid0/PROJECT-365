import { createFinanceSubscriptionSchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ subscriptions: await financeRepository.listSubscriptions(user.id) });
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, createFinanceSubscriptionSchema);
    return Response.json({ subscription: await financeRepository.createSubscription(user.id, input) }, { status: 201 });
  } catch (error) { return routeErrorResponse(error); }
}
