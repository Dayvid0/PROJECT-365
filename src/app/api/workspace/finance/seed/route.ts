import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const { user } = await requireSession();
    return Response.json(await financeRepository.seedWorkbook(user.id), { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
