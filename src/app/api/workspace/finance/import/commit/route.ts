import { financeImportCommitSchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, financeImportCommitSchema);
    return Response.json(await financeRepository.importRows(user.id, input), { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
