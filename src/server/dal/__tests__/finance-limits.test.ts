import { beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  connection: null as Awaited<ReturnType<typeof import("@/server/db/client")["createDbConnection"]>> | null,
}));

vi.mock("@/server/db", async () => {
  const nodeFs = await import("node:fs");
  const nodePath = await import("node:path");
  const { createDbConnection } = await import("@/server/db/client");

  const connection = createDbConnection({ url: ":memory:" });
  const migrationsDir = nodePath.resolve(process.cwd(), "drizzle");
  const migrations = nodeFs.readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const migration of migrations) {
    const sql = nodeFs.readFileSync(nodePath.join(migrationsDir, migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (!trimmed || trimmed.includes("ALTER COLUMN")) continue;
      await connection.client.execute(trimmed);
    }
  }
  await connection.enableForeignKeys();
  testState.connection = connection;

  return {
    db: connection.db,
    dbConnection: connection,
    libsqlClient: connection.client,
    createDbConnection,
  };
});

import {
  createFinanceAccountSchema,
  createFinanceDebtSchema,
  createFinanceGoalSchema,
  createFinanceTransactionSchema,
} from "@/domain/finance/validation";
import { users } from "@/server/db/schema";
import { financeRepository } from "../finance-repository";

const user = "limits-user";
let accountId = "";

async function bootstrap() {
  return financeRepository.getBootstrap(user);
}

function repay(amount: number, debtId: string, overrides: Record<string, unknown> = {}) {
  return createFinanceTransactionSchema.parse({
    accountId, type: "loan_repayment", amount, debtId,
    occurredOn: "2026-12-08", datePrecision: "day", description: "Repayment probe",
    ...overrides,
  });
}

async function makeDebt(originalAmount: number) {
  return (await financeRepository.create(user, "debts", createFinanceDebtSchema.parse({
    lender: "Limits lender", originalAmount, interestRateBps: 0, status: "open", loanDate: "2026-12-01",
  }))).id;
}

async function capture(promise: Promise<unknown>) {
  try {
    await promise;
    return null;
  } catch (error) {
    const e = error as { code?: string; message?: string; statusCode?: number };
    return { code: e.code, message: e.message, statusCode: e.statusCode };
  }
}

describe("debt repayment and savings contribution limits", () => {
  beforeAll(async () => {
    await testState.connection!.db.insert(users).values({
      id: user, name: user, email: `${user}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    });
    accountId = (await financeRepository.create(user, "accounts", createFinanceAccountSchema.parse({
      name: "Limits cash", type: "cash", openingBalance: 1000,
    }))).id;
  });

  it("rejects repayment above the outstanding balance and changes nothing", async () => {
    const debtId = await makeDebt(300);
    const err = await capture(financeRepository.create(user, "transactions", repay(301, debtId)));
    expect(err?.statusCode).toBe(400);
    expect(err?.message).toContain("300");
    const boot = await bootstrap();
    expect(boot.debts.find((d) => d.id === debtId)?.outstandingBalance).toBe(300);
    expect(boot.accounts.find((a) => a.id === accountId)?.currentBalance).toBe(1000);
    expect(boot.transactions.filter((t) => t.debtId === debtId)).toHaveLength(0);
  });

  it("allows repayment of exactly the outstanding balance", async () => {
    const debtId = await makeDebt(300);
    const res = await financeRepository.create(user, "transactions", repay(300, debtId));
    expect(res.id).toBeTruthy();
    const boot = await bootstrap();
    const debt = boot.debts.find((d) => d.id === debtId);
    expect(debt?.outstandingBalance).toBe(0);
    expect(debt?.totalPrincipalPaid).toBe(300);
  });

  it("double-submitted repayment with one idempotency key applies once", async () => {
    const debtId = await makeDebt(500);
    const key = "repay-double-1";
    const first = await financeRepository.create(user, "transactions", repay(200, debtId), { idempotencyKey: key });
    const second = await financeRepository.create(user, "transactions", repay(200, debtId), { idempotencyKey: key });
    expect(second.id).toBe(first.id);
    expect(second.replayed).toBe(true);
    const boot = await bootstrap();
    expect(boot.debts.find((d) => d.id === debtId)?.outstandingBalance).toBe(300);
    expect(boot.transactions.filter((t) => t.description === "Repayment probe" && t.debtId === debtId)).toHaveLength(1);
  });

  it("update path rejects raising a repayment above the outstanding balance", async () => {
    const debtId = await makeDebt(300);
    const created = await financeRepository.create(user, "transactions", repay(100, debtId));
    const err = await capture(financeRepository.update(user, "transactions", created.id, { amount: 301 }));
    expect(err?.statusCode).toBe(400);
    const ok = await financeRepository.update(user, "transactions", created.id, { amount: 300 });
    expect(ok.id).toBe(created.id);
    const boot = await bootstrap();
    expect(boot.debts.find((d) => d.id === debtId)?.outstandingBalance).toBe(0);
  });

  it("savings allocation beyond target is allowed with a goal_target_exceeded warning", async () => {
    const goalId = (await financeRepository.create(user, "goals", createFinanceGoalSchema.parse({
      name: "Limits goal", targetAmount: 200, openingSaved: 0,
    }))).id;
    const res = await financeRepository.create(user, "transactions", createFinanceTransactionSchema.parse({
      accountId, type: "savings_allocation", goalId, amount: 250,
      occurredOn: "2026-12-08", datePrecision: "day", description: "Savings probe",
    }));
    expect(res.warnings).toContain("goal_target_exceeded");
    const boot = await bootstrap();
    expect(boot.goals.find((g) => g.id === goalId)?.currentSaved).toBe(250);
  });

  it("savings allocation within target carries no warning", async () => {
    const goalId = (await financeRepository.create(user, "goals", createFinanceGoalSchema.parse({
      name: "Limits goal 2", targetAmount: 1000, openingSaved: 0,
    }))).id;
    const res = await financeRepository.create(user, "transactions", createFinanceTransactionSchema.parse({
      accountId, type: "savings_allocation", goalId, amount: 100,
      occurredOn: "2026-12-08", datePrecision: "day", description: "Savings probe 2",
    }));
    expect(res.warnings ?? []).not.toContain("goal_target_exceeded");
  });
});
