import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    // The bundled workbook is not a generic starter ledger.
    const { user } = await requirePlatformOwner();
    return Response.json(await financeRepository.seedWorkbook(user.id), { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
