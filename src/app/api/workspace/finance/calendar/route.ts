import { and, eq, gte, lte } from "drizzle-orm";
import { requireSession } from "@/server/dal/auth-guard";
import { db } from "@/server/db";
import { financeTransactions } from "@/server/db/schema";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const url = new URL(request.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    if (!from || !to) return Response.json({ error: { code: "VALIDATION_ERROR", message: "from and to are required (YYYY-MM-DD)." } }, { status: 400 });
    const rows = await db.select().from(financeTransactions).where(
      and(eq(financeTransactions.userId, user.id), gte(financeTransactions.occurredOn, from), lte(financeTransactions.occurredOn, to))
    );
    const byDate: Record<string, { expense: number; income: number; count: number }> = {};
    for (const r of rows) {
      if (!r.occurredOn) continue;
      const entry = byDate[r.occurredOn] ??= { expense: 0, income: 0, count: 0 };
      entry.count += 1;
      if (r.type === "expense" || r.type === "interest" || r.type === "loan_repayment") entry.expense += r.amount;
      if (r.type === "income" || r.type === "loan_received") entry.income += r.amount;
    }
    return Response.json({ from, to, days: byDate });
  } catch (error) { return routeErrorResponse(error); }
}
