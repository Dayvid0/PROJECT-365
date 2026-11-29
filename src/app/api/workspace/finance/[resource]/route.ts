import {
  createFinanceAccountSchema,
  createFinanceBudgetSchema,
  createFinanceCategorySchema,
  createFinanceDebtSchema,
  createFinanceGoalSchema,
  createFinanceRecurringSchema,
  createFinanceTransactionSchema,
  financeResourceRequestSchema,
  financeResourceSchema,
} from "@/domain/finance/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { financeRepository } from "@/server/dal/finance-repository";
import { ValidationError } from "@/server/dal/errors";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ resource: string }> };

function parseCreate(resource: string, data: unknown): unknown {
  switch (resource) {
    case "accounts": return createFinanceAccountSchema.parse(data ?? {});
    case "categories": return createFinanceCategorySchema.parse(data ?? {});
    case "transactions": return createFinanceTransactionSchema.parse(data ?? {});
    case "budgets": return createFinanceBudgetSchema.parse(data ?? {});
    case "goals": return createFinanceGoalSchema.parse(data ?? {});
    case "debts": return createFinanceDebtSchema.parse(data ?? {});
    case "recurring": return createFinanceRecurringSchema.parse(data ?? {});
    default: throw new ValidationError("Unknown finance resource.");
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { resource: pathResource } = await context.params;
    const resource = financeResourceSchema.parse(pathResource);
    const body = financeResourceRequestSchema.parse(await request.json());
    if (body.resource !== resource) throw new ValidationError("Resource does not match the request path.");
    if (body.id) throw new ValidationError("Use PATCH to update a record.");
    const result = await financeRepository.create(user.id, resource, parseCreate(resource, body.data));
    return Response.json(result, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { resource: pathResource } = await context.params;
    const resource = financeResourceSchema.parse(pathResource);
    const body = financeResourceRequestSchema.parse(await request.json());
    if (body.resource !== resource) throw new ValidationError("Resource does not match the request path.");
    if (!body.id) throw new ValidationError("A record id is required.");
    const result = await financeRepository.update(user.id, resource, body.id, body.data ?? {});
    return Response.json(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const { user } = await requireSession();
    const { resource: pathResource } = await context.params;
    const resource = financeResourceSchema.parse(pathResource);
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new ValidationError("A record id is required.");
    await financeRepository.remove(user.id, resource, id);
    return Response.json({ deleted: true, resource, id });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
