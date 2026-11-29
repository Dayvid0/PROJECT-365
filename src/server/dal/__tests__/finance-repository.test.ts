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
      // SQLite cannot execute libSQL's ALTER COLUMN syntax; those columns are
      // outside the finance tables this repository test exercises.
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

import { createFinanceTransactionSchema } from "@/domain/finance/validation";
import { users } from "@/server/db/schema";
import { financeRepository } from "../finance-repository";

const userId = "finance-repository-test-user";
const debtId = "seed-debt-workbook-loans";

function metric(bootstrap: Awaited<ReturnType<typeof financeRepository.getBootstrap>>, label: string) {
  return bootstrap.overview.metrics.find((item) => item.label === label)?.value;
}

describe("finance repository derivation with workbook history", () => {
  beforeAll(async () => {
    await testState.connection!.db.insert(users).values({
      id: userId,
      name: "Finance repository test",
      email: "finance-repository@example.test",
      emailVerified: false,
      image: null,
      timezone: "UTC",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  it("derives borrowing and principal repayment through the repository path", async () => {
    const baseline = await financeRepository.getBootstrap(userId);
    const baselineDebt = baseline.debts.find((item) => item.id === debtId);
    expect(baselineDebt?.outstandingBalance).toBe(280_000);
    expect(metric(baseline, "Income")).toBe(893_500);
    expect(metric(baseline, "Spending")).toBe(783_900);

    const borrow = await financeRepository.create(userId, "transactions", createFinanceTransactionSchema.parse({
      accountId: "seed-account-cash",
      type: "loan_received",
      amount: 3_000,
      debtId,
      occurredOn: "2026-11-29",
      occurredAt: null,
      datePrecision: "day",
      description: "Repository borrowing after workbook history",
      tags: [],
      source: "manual",
    }));
    expect(borrow.resource).toBe("transactions");

    const afterBorrow = await financeRepository.getBootstrap(userId);
    expect(afterBorrow.debts.find((item) => item.id === debtId)?.outstandingBalance).toBe(283_000);
    expect(metric(afterBorrow, "Net worth")).toBe(metric(baseline, "Net worth"));
    expect(metric(afterBorrow, "Income")).toBe(metric(baseline, "Income"));

    await financeRepository.create(userId, "transactions", createFinanceTransactionSchema.parse({
      accountId: "seed-account-cash",
      type: "loan_repayment",
      amount: 1_000,
      debtId,
      occurredOn: "2026-11-29",
      occurredAt: null,
      datePrecision: "day",
      description: "Repository principal repayment after workbook history",
      tags: [],
      source: "manual",
    }));

    const afterRepay = await financeRepository.getBootstrap(userId);
    const updatedDebt = afterRepay.debts.find((item) => item.id === debtId);
    expect(updatedDebt?.outstandingBalance).toBe(282_000);
    expect(updatedDebt?.totalPrincipalPaid).toBe(2_430_940);
    expect(metric(afterRepay, "Net worth")).toBe(metric(baseline, "Net worth"));
    expect(metric(afterRepay, "Income")).toBe(metric(baseline, "Income"));
    expect(metric(afterRepay, "Spending")).toBe(metric(baseline, "Spending"));
  });
});
