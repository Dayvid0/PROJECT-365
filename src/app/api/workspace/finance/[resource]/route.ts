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

// Grace-period observability: count transaction creates that arrive without
// an Idempotency-Key so the required-key cutoff can be chosen from data.
let missingIdempotencyKeyCount = 0;
function noteMissingIdempotencyKey() {
  missingIdempotencyKeyCount += 1;
  if (missingIdempotencyKeyCount % 100 === 0) {
    console.info(`[idempotency] ${missingIdempotencyKeyCount} finance transaction creates without Idempotency-Key (grace period)`);
  }
}

function parseIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get("idempotency-key")?.trim();
  if (!raw) return null;
  if (raw.length > 200) throw new ValidationError("Invalid Idempotency-Key header.");
  return raw;
}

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
    const idempotencyKey = resource === "transactions" ? parseIdempotencyKey(request) : null;
    if (resource === "transactions" && !idempotencyKey) noteMissingIdempotencyKey();
    const result = await financeRepository.create(user.id, resource, parseCreate(resource, body.data), { idempotencyKey });
    return Response.json(result, {
      status: 201,
      headers: result.replayed ? { "Idempotent-Replay": "true" } : undefined,
    });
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
