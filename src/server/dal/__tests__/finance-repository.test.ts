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

import { parseFinanceWorkbook } from "@/domain/finance/import";
import { createFinanceAccountSchema, createFinanceRecurringSchema, createFinanceTransactionSchema, financeImportCommitSchema } from "@/domain/finance/validation";
import { users } from "@/server/db/schema";
import { financeRepository } from "../finance-repository";
import { insightsRepository } from "../insights-repository";
import { overviewRepository } from "../overview-repository";

const userId = "finance-repository-test-user";
const debtId = "seed-debt-workbook-loans";

function metric(bootstrap: Awaited<ReturnType<typeof financeRepository.getBootstrap>>, label: string) {
  return bootstrap.overview.metrics.find((item) => item.label === label)?.value;
}

describe("finance summaries use recorded account balances, not cents", () => {
  const primary = "qa-finance-summary";
  const second = "qa-finance-second";
  const unverified = "qa-finance-unverified";
  beforeAll(async () => {
    await testState.connection!.db.insert(users).values([primary, second, unverified].map((id) => ({
      id, name: id, email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    })));
  });

  const addAccount = (owner: string, type: "cash" | "savings" | "bank", currency: string, openingBalance: number) =>
    financeRepository.create(owner, "accounts", createFinanceAccountSchema.parse({ name: `${type} ${currency}`, type, currency, openingBalance }));

  it("reconciles both workspace surfaces with the ledger and uses the linked account currency for recurring expenses", async () => {
    const cash = await addAccount(primary, "cash", "UGX", 440_000);
    await addAccount(primary, "savings", "UGX", 250_000);
    const euro = await addAccount(primary, "bank", "EUR", 60);
    await financeRepository.create(primary, "transactions", createFinanceTransactionSchema.parse({
      accountId: cash.id, type: "income", amount: 10_000, description: "Recorded income", occurredOn: "2026-12-01", datePrecision: "day",
    }));
    const today = new Date().toISOString().slice(0, 10);
    for (const rule of [
      { accountId: cash.id, amount: 25_000, type: "expense" },
      { accountId: euro.id, amount: 20, type: "expense" },
      { accountId: cash.id, amount: 800, type: "income" },
      { accountId: cash.id, amount: 1_000, type: "expense", endDate: "2026-01-01", isActive: false },
    ]) {
      await financeRepository.create(primary, "recurring", createFinanceRecurringSchema.parse({
        name: "QA next run", cadence: "monthly", nextRunDate: today, ...rule,
      }));
    }
    const ledger = await financeRepository.getBootstrap(primary);
    expect(ledger.accounts.find(({ id }) => id === cash.id)?.currentBalance).toBe(450_000);
    const expected = { state: "available", currency: "UGX", allAccountBalance: 700_000, liquidBalance: 450_000,
      upcomingObligations30d: 25_000, liquidAfterObligations: 425_000, upcomingCount: 1, excludedCurrencies: ["EUR"] };
    expect(await financeRepository.getSummary(primary)).toEqual(expected);
    expect((await overviewRepository.get(primary, today)).finance).toEqual({ summary: expected });
    expect((await insightsRepository.get(primary)).finance).toEqual(expected);
  });

  it("distinguishes no accounts, unreported foreign balances and real zero in a non-default currency", async () => {
    expect(await financeRepository.getSummary(second)).toEqual({ state: "no-accounts" });
    await addAccount(second, "cash", "USD", 0);
    expect(await financeRepository.getSummary(second)).toEqual({ state: "no-reporting-accounts", currency: "UGX", excludedCurrencies: ["USD"] });
    await financeRepository.updatePreferences(second, { currency: "USD" });
    expect(await financeRepository.getSummary(second)).toEqual({ state: "available", currency: "USD", allAccountBalance: 0,
      liquidBalance: 0, upcomingObligations30d: 0, liquidAfterObligations: 0, upcomingCount: 0, excludedCurrencies: [] });
  });

  it("does not present a reporting balance after an unconverted cross-currency transfer", async () => {
    const source = await addAccount(unverified, "cash", "UGX", 450_000);
    const destination = await addAccount(unverified, "bank", "EUR", 60);
    await financeRepository.create(unverified, "transactions", createFinanceTransactionSchema.parse({
      accountId: source.id, relatedAccountId: destination.id, type: "transfer", amount: 10_000,
      description: "Legacy transfer without FX", occurredOn: "2026-12-01", datePrecision: "day",
    }));
    expect(await financeRepository.getSummary(unverified)).toEqual({ state: "unavailable" });
  });
});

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
    const empty = await financeRepository.getBootstrap(userId, "monthly", "2026-11");
    expect(empty.accounts).toEqual([]);
    expect(empty.transactions).toEqual([]);
    expect(await financeRepository.exportData(userId)).toMatchObject({ accounts: [], transactions: [] });

    expect(await financeRepository.seedWorkbook(userId)).toMatchObject({ seeded: true });
    const baseline = await financeRepository.getBootstrap(userId, "monthly", "2026-11");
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

    const afterBorrow = await financeRepository.getBootstrap(userId, "monthly", "2026-11");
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

    const afterRepay = await financeRepository.getBootstrap(userId, "monthly", "2026-11");
    const updatedDebt = afterRepay.debts.find((item) => item.id === debtId);
    expect(updatedDebt?.outstandingBalance).toBe(282_000);
    expect(updatedDebt?.totalPrincipalPaid).toBe(2_430_940);
    expect(metric(afterRepay, "Net worth")).toBe(metric(baseline, "Net worth"));
    expect(metric(afterRepay, "Income")).toBe(metric(baseline, "Income"));
    expect(metric(afterRepay, "Spending")).toBe(metric(baseline, "Spending"));
  });
});

describe("finance workbook commit", () => {
  const importUserId = "finance-import-test-user";

  beforeAll(async () => {
    await testState.connection!.db.insert(users).values({
      id: importUserId,
      name: "Finance import test",
      email: "finance-import@example.test",
      emailVerified: false,
      timezone: "UTC",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  it("writes dated and undated rows without importing rows with errors", async () => {
    const preview = parseFinanceWorkbook(Buffer.from([
      "Date,Income,Food",
      "2026-12-01,100,",
      ",,300",
      "2026-12-02,,-200",
    ].join("\n")), "review.csv");
    const invalid = { ...preview.rows[0], row: 5, datePrecision: "unknown" };
    const commit = financeImportCommitSchema.parse({ fileName: preview.fileName, rows: [...preview.rows, invalid] });

    await expect(financeRepository.importRows(importUserId, { ...commit, rows: commit.rows.slice(2) }))
      .rejects.toThrow("No workbook rows are ready to import.");
    expect(await financeRepository.exportData(importUserId)).toMatchObject({ accounts: [], transactions: [] });

    await expect(financeRepository.importRows(importUserId, commit)).resolves.toMatchObject({ imported: 2 });
    const { transactions } = await financeRepository.exportData(importUserId);
    expect(transactions).toHaveLength(2);
    expect(transactions).toEqual(expect.arrayContaining([
      expect.objectContaining({ amount: 100, occurredOn: "2026-12-01", datePrecision: "day" }),
      expect.objectContaining({ amount: 300, occurredOn: null, datePrecision: "unknown" }),
    ]));
  });
});
