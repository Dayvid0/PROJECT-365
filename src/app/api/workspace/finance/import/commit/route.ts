import {
  financeImportCommitSchema,
  validateFinanceImportRows,
} from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { ValidationError } from "@/server/dal/errors";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, financeImportCommitSchema);
    const issues = validateFinanceImportRows(input.rows);
    if (issues.length > 0) throw new ValidationError(issues.slice(0, 3).join(" "));
    return Response.json(await financeRepository.importRows(user.id, input), { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
