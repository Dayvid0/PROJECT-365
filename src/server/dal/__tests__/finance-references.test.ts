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
  createFinanceBudgetSchema,
  createFinanceCategorySchema,
  createFinanceDebtSchema,
  createFinanceGoalSchema,
  createFinanceRecurringSchema,
  createFinanceTransactionSchema,
} from "@/domain/finance/validation";
import { users } from "@/server/db/schema";
import { financeRepository } from "../finance-repository";

const userA = "refs-user-a";
const userB = "refs-user-b";
const NONEXISTENT = "01AAAAAAAAAAAAAAAAAAAAAAAA";
const NOT_FOUND_MESSAGE = "Linked entity was not found in your workspace.";

async function capture(promise: Promise<unknown>) {
  try {
    await promise;
    return null;
  } catch (error) {
    const e = error as { code?: string; message?: string; statusCode?: number };
    return { code: e.code, message: e.message, statusCode: e.statusCode };
  }
}

describe("finance referenced-id ownership validation", () => {
  const own = { account: "", account2: "", category: "", debt: "", goal: "", recurring: "", paymentMethod: "" };
  const foreign = { account: "", category: "", debt: "", goal: "", recurring: "", paymentMethod: "" };

  beforeAll(async () => {
    await testState.connection!.db.insert(users).values([
      { id: userA, name: userA, email: `${userA}@example.test`, createdAt: new Date(), updatedAt: new Date() },
      { id: userB, name: userB, email: `${userB}@example.test`, createdAt: new Date(), updatedAt: new Date() },
    ]);
    const mk = async (user: string, prefix: string) => ({
      account: (await financeRepository.create(user, "accounts", createFinanceAccountSchema.parse({ name: `${prefix} cash`, type: "cash", openingBalance: 1000 }))).id,
      account2: (await financeRepository.create(user, "accounts", createFinanceAccountSchema.parse({ name: `${prefix} savings`, type: "savings", openingBalance: 500 }))).id,
      category: (await financeRepository.create(user, "categories", createFinanceCategorySchema.parse({ name: `${prefix} cat`, kind: "expense" }))).id,
      debt: (await financeRepository.create(user, "debts", createFinanceDebtSchema.parse({ lender: `${prefix} lender`, originalAmount: 300, status: "open" }))).id,
      goal: (await financeRepository.create(user, "goals", createFinanceGoalSchema.parse({ name: `${prefix} goal`, targetAmount: 1000 }))).id,
      paymentMethod: (await financeRepository.createPaymentMethod(user, { name: `${prefix} card` })).id,
    });
    Object.assign(own, await mk(userA, "A"));
    const b = await mk(userB, "B");
    Object.assign(foreign, b);
    own.recurring = (await financeRepository.create(userA, "recurring", createFinanceRecurringSchema.parse({
      name: "A rule", type: "expense", accountId: own.account, amount: 10, cadence: "monthly", nextRunDate: "2026-12-15",
    }))).id;
    foreign.recurring = (await financeRepository.create(userB, "recurring", createFinanceRecurringSchema.parse({
      name: "B rule", type: "expense", accountId: b.account, amount: 10, cadence: "monthly", nextRunDate: "2026-12-15",
    }))).id;
  });

  function tx(overrides: Record<string, unknown>) {
    return createFinanceTransactionSchema.parse({
      accountId: own.account,
      type: "expense",
      amount: 100,
      occurredOn: "2026-12-08",
      datePrecision: "day",
      description: "Reference probe",
      ...overrides,
    });
  }

  const uniform400 = { code: "VALIDATION_ERROR", message: NOT_FOUND_MESSAGE, statusCode: 400 };

  it("own referenced ids succeed", async () => {
    const res = await financeRepository.create(userA, "transactions", tx({
      type: "transfer", relatedAccountId: own.account2, categoryId: own.category,
    }));
    expect(res.id).toBeTruthy();
  });

  it("foreign and nonexistent accountId are indistinguishable 400s", async () => {
    const f = await capture(financeRepository.create(userA, "transactions", tx({ accountId: foreign.account })));
    const n = await capture(financeRepository.create(userA, "transactions", tx({ accountId: NONEXISTENT })));
    expect(f).toEqual(uniform400);
    expect(n).toEqual(f);
  });

  it("foreign and nonexistent relatedAccountId (transfer) are indistinguishable 400s and balances unchanged", async () => {
    const before = (await financeRepository.getBootstrap(userA)).accounts.find((a) => a.id === own.account)?.currentBalance;
    const f = await capture(financeRepository.create(userA, "transactions", tx({ type: "transfer", relatedAccountId: foreign.account })));
    const n = await capture(financeRepository.create(userA, "transactions", tx({ type: "transfer", relatedAccountId: NONEXISTENT })));
    expect(f).toEqual(uniform400);
    expect(n).toEqual(f);
    const after = (await financeRepository.getBootstrap(userA)).accounts.find((a) => a.id === own.account)?.currentBalance;
    expect(after).toBe(before);
  });

  it("transfer to the same account is rejected", async () => {
    const err = await capture(financeRepository.create(userA, "transactions", tx({ type: "transfer", relatedAccountId: own.account })));
    expect(err?.statusCode).toBe(400);
    expect(err?.message).toContain("different");
  });

  it("foreign/nonexistent debtId, goalId, categoryId and recurringRuleId are uniform 400s", async () => {
    const cases: [Record<string, unknown>, Record<string, unknown>][] = [
      [{ type: "loan_repayment", debtId: foreign.debt }, { type: "loan_repayment", debtId: NONEXISTENT }],
      [{ type: "savings_allocation", goalId: foreign.goal }, { type: "savings_allocation", goalId: NONEXISTENT }],
      [{ categoryId: foreign.category }, { categoryId: NONEXISTENT }],
      [{ recurringRuleId: foreign.recurring }, { recurringRuleId: NONEXISTENT }],
    ];
    for (const [f, n] of cases) {
      const fe = await capture(financeRepository.create(userA, "transactions", tx(f)));
      const ne = await capture(financeRepository.create(userA, "transactions", tx(n)));
      expect(fe).toEqual(uniform400);
      expect(ne).toEqual(fe);
    }
  });

  it("update path rejects a foreign relatedAccountId and leaves the row unchanged", async () => {
    const created = await financeRepository.create(userA, "transactions", tx({ description: "Update probe" }));
    const err = await capture(financeRepository.update(userA, "transactions", created.id, { relatedAccountId: foreign.account }));
    expect(err).toEqual(uniform400);
    const rows = (await financeRepository.getBootstrap(userA)).transactions.filter((t) => t.id === created.id);
    expect(rows[0]?.relatedAccountId).toBeNull();
  });

  it("recurring-rule and budget creation reject foreign references uniformly", async () => {
    const rule = (accountId: string) => createFinanceRecurringSchema.parse({
      name: "Probe rule", type: "expense", accountId, amount: 10, cadence: "monthly", nextRunDate: "2026-12-15",
    });
    expect(await capture(financeRepository.create(userA, "recurring", rule(foreign.account)))).toEqual(uniform400);
    expect(await capture(financeRepository.create(userA, "recurring", rule(NONEXISTENT)))).toEqual(uniform400);

    const budget = (categoryId: string) => createFinanceBudgetSchema.parse({
      scope: "category", categoryId, period: "monthly", amount: 500, rollover: false, startDate: "2026-12-01", isActive: true,
    });
    expect(await capture(financeRepository.create(userA, "budgets", budget(foreign.category)))).toEqual(uniform400);
    expect(await capture(financeRepository.create(userA, "budgets", budget(NONEXISTENT)))).toEqual(uniform400);
  });

  it("subscription creation rejects foreign account/payment-method references uniformly", async () => {
    const base = { name: "Probe sub", amount: 10, nextDueDate: "2026-12-20" };
    expect(await capture(financeRepository.createSubscription(userA, { ...base, accountId: foreign.account }))).toEqual(uniform400);
    expect(await capture(financeRepository.createSubscription(userA, { ...base, accountId: NONEXISTENT }))).toEqual(uniform400);
    expect(await capture(financeRepository.createSubscription(userA, { ...base, paymentMethodId: foreign.paymentMethod }))).toEqual(uniform400);
    expect(await capture(financeRepository.createSubscription(userA, { ...base, paymentMethodId: NONEXISTENT }))).toEqual(uniform400);
    const ok = await financeRepository.createSubscription(userA, { ...base, accountId: own.account, paymentMethodId: own.paymentMethod });
    expect(ok.id).toBeTruthy();
  });
});
