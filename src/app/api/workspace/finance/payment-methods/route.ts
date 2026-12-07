import { createFinancePaymentMethodSchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ paymentMethods: await financeRepository.listPaymentMethods(user.id) });
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, createFinancePaymentMethodSchema);
    return Response.json({ paymentMethod: await financeRepository.createPaymentMethod(user.id, input) }, { status: 201 });
  } catch (error) { return routeErrorResponse(error); }
}
