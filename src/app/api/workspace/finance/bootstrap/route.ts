import { financeBootstrapQuerySchema } from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const { period, month } = financeBootstrapQuerySchema.parse(query);
    return Response.json(await financeRepository.getBootstrap(user.id, period, month), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
