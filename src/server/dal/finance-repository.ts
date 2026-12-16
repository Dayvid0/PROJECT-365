import { createHash } from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { ulid } from "ulidx";
import {
  buildFinanceMonthPage,
  buildFinanceOverview,
  buildFinanceReports,
  currentFinanceMonth,
  deriveLedgerState,
  financeMonthNow,
} from "@/domain/finance/calculations";
import { FINANCE_DEFAULT_CURRENCY, isLiquidFinanceAccount } from "@/domain/finance/constants";
import type { FinanceBackupInput } from "@/domain/finance/backup";
import { buildWorkbookSeed, FINANCE_SEED_BATCH_ID, type WorkbookSeed } from "@/domain/finance/seed";
import type {
  FinanceAccount,
  FinanceBootstrap,
  FinanceBudget,
  FinanceCategory,
  FinanceCategoryKind,
  FinanceDebt,
  FinanceImportBatch,
  FinancePaymentMethod,
  FinancePeriod,
  FinancePreferences,
  FinanceRecurringRule,
  FinanceSavingsGoal,
  FinanceSubscription,
  FinanceSummary,
  FinanceTransaction,
} from "@/domain/finance/types";
import {
  isFinanceImportRowReady,
  type CreateFinanceAccountInput,
  type CreateFinanceBudgetInput,
  type CreateFinanceCategoryInput,
  type CreateFinanceDebtInput,
  type CreateFinanceGoalInput,
  type CreateFinanceRecurringInput,
  type CreateFinanceTransactionInput,
  type FinanceImportCommitInput,
  type SuspectedDuplicate,
} from "@/domain/finance/validation";
import { db, type DbExecutor } from "@/server/db";
import { insertInBatches } from "./batch";
import {
  financeAccounts,
  financeBudgets,
  financeCategories,
  financeDebts,
  financeGoals,
  financeImportBatches,
  financePaymentMethods,
  financePreferences,
  financeRecurringRules,
  financeSubscriptions,
  financeTransactions,
  type FinanceAccountRow,
  type FinanceBudgetRow,
  type FinanceCategoryRow,
  type FinanceDebtRow,
  type FinanceGoalRow,
  type FinanceImportBatchRow,
  type FinancePaymentMethodRow,
  type FinancePreferenceRow,
  type FinanceRecurringRow,
  type FinanceSubscriptionRow,
  type FinanceTransactionRow,
} from "@/server/db/schema";
import { DalError, NotFoundError, ValidationError } from "./errors";

function addDaysToDateKey(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}


function toAccount(row: FinanceAccountRow): FinanceAccount {
  return {
    id: row.id, userId: row.userId, name: row.name, type: row.type,
    currency: row.currency, openingBalance: row.openingBalance,
    currentBalance: row.currentBalance, isSample: row.isSample,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}

function toCategory(row: FinanceCategoryRow): FinanceCategory {
  return {
    id: row.id, userId: row.userId, name: row.name, kind: row.kind,
    position: row.position, isActive: row.isActive,
  };
}

function toTransaction(row: FinanceTransactionRow): FinanceTransaction {
  return {
    id: row.id, userId: row.userId, accountId: row.accountId,
    relatedAccountId: row.relatedAccountId, type: row.type,
    categoryId: row.categoryId, subcategory: row.subcategory, amount: row.amount,
    occurredOn: row.occurredOn, occurredAt: row.occurredAt?.getTime() ?? null,
    datePrecision: row.datePrecision, description: row.description,
    merchant: row.merchant, notes: row.notes, tags: row.tags ?? [],
    source: row.source, importBatchId: row.importBatchId,
    importRowKey: row.importRowKey, debtId: row.debtId, goalId: row.goalId,
    recurringRuleId: row.recurringRuleId,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}

function toBudget(row: FinanceBudgetRow): FinanceBudget {
  return {
    id: row.id, userId: row.userId, scope: row.scope, categoryId: row.categoryId,
    period: row.period, amount: row.amount, rollover: row.rollover,
    startDate: row.startDate, isActive: row.isActive,
  };
}

function toGoal(row: FinanceGoalRow): FinanceSavingsGoal {
  return {
    id: row.id, userId: row.userId, name: row.name, targetAmount: row.targetAmount,
    openingSaved: row.openingSaved, currentSaved: row.currentSaved,
    targetDate: row.targetDate, contributionFrequency: row.contributionFrequency,
    contributionAmount: row.contributionAmount, position: row.position,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}

function toDebt(row: FinanceDebtRow): FinanceDebt {
  return {
    id: row.id, userId: row.userId, lender: row.lender,
    originalAmount: row.originalAmount, outstandingBalance: row.outstandingBalance,
    totalPrincipalPaid: row.totalPrincipalPaid, totalInterestPaid: row.totalInterestPaid,
    interestRateBps: row.interestRateBps, loanDate: row.loanDate, dueDate: row.dueDate,
    status: row.status, notes: row.notes,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}



function toPaymentMethod(row: FinancePaymentMethodRow): FinancePaymentMethod {
  return {
    id: row.id, userId: row.userId, name: row.name, type: row.type as FinancePaymentMethod["type"],
    details: row.details ?? null, isDefault: row.isDefault,
    archivedAt: row.archivedAt?.getTime() ?? null,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}

function toSubscription(row: FinanceSubscriptionRow): FinanceSubscription {
  return {
    id: row.id, userId: row.userId, name: row.name, amount: row.amount,
    currency: row.currency, cadence: row.cadence, nextDueDate: row.nextDueDate,
    endDate: row.endDate ?? null, accountId: row.accountId ?? null,
    paymentMethodId: row.paymentMethodId ?? null, categoryId: row.categoryId ?? null,
    notes: row.notes ?? null, isActive: row.isActive,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}
function toPreferences(row: FinancePreferenceRow): FinancePreferences {
  return {
    userId: row.userId,
    currency: row.currency,
    startingBalance: row.startingBalance,
    currentBalanceAnchor: row.currentBalanceAnchor,
    budgetAnchorDay: row.budgetAnchorDay,
    updatedAt: row.updatedAt.getTime(),
  };
}
function toRecurring(row: FinanceRecurringRow): FinanceRecurringRule {
  return {
    id: row.id, userId: row.userId, name: row.name, type: row.type,
    accountId: row.accountId, relatedAccountId: row.relatedAccountId,
    categoryId: row.categoryId, amount: row.amount, cadence: row.cadence,
    nextRunDate: row.nextRunDate, endDate: row.endDate, isActive: row.isActive,
    createdAt: row.createdAt.getTime(),
  };
}

function toBatch(row: FinanceImportBatchRow): FinanceImportBatch {
  return {
    id: row.id, userId: row.userId, fileName: row.fileName, fileHash: row.fileHash ?? null, rowCount: row.rowCount,
    issueCount: row.issueCount, status: row.status, createdAt: row.createdAt.getTime(),
  };
}

/** Backup records are workspace-owned, so the redundant userId is omitted. */
function withoutUserId<T extends { userId: string }>(value: T): Omit<T, "userId"> {
  const copy = { ...value } as Partial<T>;
  delete copy.userId;
  return copy as Omit<T, "userId">;
}

async function rederiveBalances(userId: string, executor: DbExecutor = db): Promise<void> {
  const [accountRows, debtRows, goalRows, transactionRows] = await Promise.all([
    executor.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
    executor.select().from(financeDebts).where(eq(financeDebts.userId, userId)),
    executor.select().from(financeGoals).where(eq(financeGoals.userId, userId)),
    executor.select().from(financeTransactions).where(eq(financeTransactions.userId, userId)),
  ]);
  const derived = deriveLedgerState(
    {
      accounts: accountRows.map(toAccount),
      debts: debtRows.map(toDebt),
      goals: goalRows.map(toGoal),
    },
    transactionRows.map(toTransaction)
  );
  for (const account of derived.accounts) {
    await executor.update(financeAccounts)
      .set({ currentBalance: account.currentBalance, updatedAt: new Date(account.updatedAt) })
      .where(and(eq(financeAccounts.id, account.id), eq(financeAccounts.userId, userId)));
  }
  for (const debt of derived.debts) {
    await executor.update(financeDebts)
      .set({
        outstandingBalance: debt.outstandingBalance,
        totalPrincipalPaid: debt.totalPrincipalPaid,
        totalInterestPaid: debt.totalInterestPaid,
        status: debt.status,
        updatedAt: new Date(debt.updatedAt),
      })
      .where(and(eq(financeDebts.id, debt.id), eq(financeDebts.userId, userId)));
  }
  for (const goal of derived.goals) {
    await executor.update(financeGoals)
      .set({ currentSaved: goal.currentSaved, updatedAt: new Date(goal.updatedAt) })
      .where(and(eq(financeGoals.id, goal.id), eq(financeGoals.userId, userId)));
  }
}

async function insertSeed(userId: string, seed: WorkbookSeed, executor: DbExecutor): Promise<void> {
  const now = new Date();
  await executor.insert(financeAccounts).values(seed.accounts.map((account) => ({ ...account, userId, createdAt: now, updatedAt: now }))).onConflictDoNothing();
  await executor.insert(financeCategories).values(seed.categories.map((category) => ({ ...category, userId }))).onConflictDoNothing();
  await executor.insert(financeImportBatches).values({
    id: FINANCE_SEED_BATCH_ID,
    userId,
    fileName: "Monthly_Budget_Tracker (2).xlsx",
    rowCount: seed.rowCount,
    issueCount: 1,
    status: "imported",
    createdAt: now,
  }).onConflictDoNothing();
  await executor.insert(financeDebts).values(seed.debts.map((debt) => ({ ...debt, userId, createdAt: now, updatedAt: now }))).onConflictDoNothing();
  await executor.insert(financeBudgets).values(seed.budgets.map((budget) => ({ ...budget, userId }))).onConflictDoNothing();
  await executor.insert(financeTransactions).values(
    seed.transactions.map((transaction) => ({
      ...transaction,
      userId,
      occurredAt: transaction.occurredAt ? new Date(transaction.occurredAt) : null,
      createdAt: now,
      updatedAt: now,
      importBatchId: FINANCE_SEED_BATCH_ID,
    }))
  ).onConflictDoNothing();
  await rederiveBalances(userId, executor);
}

async function resolveCategoryId(
  userId: string,
  category: string | null,
  kind: FinanceCategoryKind,
  executor: DbExecutor
): Promise<string | null> {
  if (!category) return null;
  const rows = await executor.select().from(financeCategories).where(eq(financeCategories.userId, userId));
  const direct = rows.find((row) => row.id === category || row.id === `seed-category-${category}`);
  if (direct) return direct.id;
  const byName = rows.find((row) => row.name.toLowerCase() === category.toLowerCase());
  if (byName) return byName.id;
  const id = ulid();
  await executor.insert(financeCategories).values({
    id, userId,
    name: category.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
    kind,
    position: rows.length,
    isActive: true,
  });
  return id;
}

async function resolveImportAccounts(userId: string, executor: DbExecutor) {
  const rows = await executor.select().from(financeAccounts).where(eq(financeAccounts.userId, userId));
  let cash = rows.find((row) => row.type === "cash") ?? rows[0];
  if (!cash) {
    const id = ulid();
    await executor.insert(financeAccounts).values({
      id, userId, name: "Cash", type: "cash", currency: FINANCE_DEFAULT_CURRENCY,
      openingBalance: 0, currentBalance: 0, isSample: false, createdAt: new Date(), updatedAt: new Date(),
    });
    cash = {
      id, userId, name: "Cash", type: "cash", currency: FINANCE_DEFAULT_CURRENCY,
      openingBalance: 0, currentBalance: 0, isSample: false, createdAt: new Date(), updatedAt: new Date(),
    };
  }
  let savings = rows.find((row) => row.type === "savings" || row.name.toLowerCase().includes("saving"));
  if (!savings || savings.id === cash.id) {
    const id = ulid();
    await executor.insert(financeAccounts).values({
      id, userId, name: "Savings envelope", type: "savings", currency: cash.currency,
      openingBalance: 0, currentBalance: 0, isSample: false, createdAt: new Date(), updatedAt: new Date(),
    });
    savings = {
      id, userId, name: "Savings envelope", type: "savings", currency: cash.currency,
      openingBalance: 0, currentBalance: 0, isSample: false, createdAt: new Date(), updatedAt: new Date(),
    };
  }
  return { cashId: cash.id, savingsId: savings.id };
}

async function resolveImportDebt(userId: string, executor: DbExecutor): Promise<string> {
  const rows = await executor.select().from(financeDebts).where(eq(financeDebts.userId, userId));
  const existing = rows.find((row) => row.id.startsWith("seed-debt")) ?? rows[0];
  if (existing) return existing.id;
  const id = ulid();
  await executor.insert(financeDebts).values({
    id, userId, lender: "Loan (lender not recorded)", originalAmount: 0,
    outstandingBalance: 0, totalPrincipalPaid: 0, totalInterestPaid: 0,
    interestRateBps: 0, loanDate: null, dueDate: null, status: "needs_details",
    notes: "Created from imported rows; the source did not name a lender.",
    createdAt: new Date(), updatedAt: new Date(),
  });
  return id;
}

function resourcePatch(kind: string, data: Record<string, unknown>): Record<string, unknown> {
  const mapping: Record<string, Record<string, string>> = {
    accounts: { name: "name", type: "type", currency: "currency", openingBalance: "openingBalance" },
    categories: { name: "name", kind: "kind", position: "position", isActive: "isActive" },
    transactions: {
      accountId: "accountId", relatedAccountId: "relatedAccountId", type: "type",
      categoryId: "categoryId", subcategory: "subcategory", amount: "amount",
      occurredOn: "occurredOn", occurredAt: "occurredAt", datePrecision: "datePrecision",
      description: "description", merchant: "merchant", notes: "notes", tags: "tags",
      source: "source", debtId: "debtId", goalId: "goalId", recurringRuleId: "recurringRuleId",
    },
    budgets: { scope: "scope", categoryId: "categoryId", period: "period", amount: "amount", rollover: "rollover", startDate: "startDate", isActive: "isActive" },
    goals: { name: "name", targetAmount: "targetAmount", openingSaved: "openingSaved", targetDate: "targetDate", contributionFrequency: "contributionFrequency", contributionAmount: "contributionAmount", position: "position" },
    debts: { lender: "lender", originalAmount: "originalAmount", interestRateBps: "interestRateBps", loanDate: "loanDate", dueDate: "dueDate", status: "status", notes: "notes" },
    recurring: { name: "name", type: "type", accountId: "accountId", relatedAccountId: "relatedAccountId", categoryId: "categoryId", amount: "amount", cadence: "cadence", nextRunDate: "nextRunDate", endDate: "endDate", isActive: "isActive" },
  };
  const fields = mapping[kind] ?? {};
  const patch: Record<string, unknown> = {};
  for (const [inputKey, columnKey] of Object.entries(fields)) {
    if (data[inputKey] !== undefined) patch[columnKey] = data[inputKey];
  }
  return patch;
}

export interface FinanceCreateResult {
  id: string;
  resource: string;
  /** True when an idempotency key replayed an earlier identical create. */
  replayed?: boolean;
  /** Non-fatal advisories (e.g. "goal_target_exceeded"). */
  warnings?: string[];
}

type TransactionFingerprintFields = [
  string, string | null, string, string | null, string | null, number,
  string | null, number | null, string, string, string | null, string | null,
  string[], string, string | null, string | null, string | null,
];

function transactionFingerprint(fields: TransactionFingerprintFields): string {
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

function fingerprintFromInput(input: CreateFinanceTransactionInput): string {
  return transactionFingerprint([
    input.accountId, input.relatedAccountId ?? null, input.type,
    input.categoryId ?? null, input.subcategory ?? null, input.amount,
    input.occurredOn ?? null, input.occurredAt ?? null, input.datePrecision,
    input.description, input.merchant ?? null, input.notes ?? null,
    input.tags ?? [], input.source, input.debtId ?? null, input.goalId ?? null,
    input.recurringRuleId ?? null,
  ]);
}

function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message} ${String((error as { code?: unknown }).code ?? "")}` : String(error);
  return message.includes("UNIQUE") || message.includes("unique");
}

const IDEMPOTENCY_REUSE_MESSAGE = "This idempotency key was already used for a different request.";

/** Rejects a debt repayment above the debt's current outstanding balance. */
async function assertRepaymentWithinOutstanding(
  userId: string,
  tx: DbExecutor,
  input: { type: string; amount: number; debtId?: string | null },
  alreadyAppliedAmount = 0
): Promise<void> {
  if (input.type !== "loan_repayment" || !input.debtId) return;
  const [debt] = await tx.select().from(financeDebts)
    .where(and(eq(financeDebts.id, input.debtId), eq(financeDebts.userId, userId)))
    .limit(1);
  const outstanding = (debt?.outstandingBalance ?? 0) + alreadyAppliedAmount;
  if (input.amount > outstanding) {
    throw new ValidationError(`Repayment exceeds the remaining balance of ${outstanding}.`);
  }
}

/** Advisory when a savings allocation pushes a goal past its target. */
async function savingsTargetWarnings(tx: DbExecutor, userId: string, goalId: string | null | undefined): Promise<string[]> {
  if (!goalId) return [];
  const [goal] = await tx.select().from(financeGoals)
    .where(and(eq(financeGoals.id, goalId), eq(financeGoals.userId, userId)))
    .limit(1);
  return goal && goal.currentSaved > goal.targetAmount ? ["goal_target_exceeded"] : [];
}

/** Rows in an import that look like records already in the ledger (never rejects). */
async function suspectedDuplicates(
  userId: string,
  executor: DbExecutor,
  rows: FinanceImportCommitInput["rows"]
): Promise<SuspectedDuplicate[]> {
  if (!rows.length) return [];
  const existing = await executor.select().from(financeTransactions).where(eq(financeTransactions.userId, userId));
  const byNaturalKey = new Map<string, typeof existing[number]>();
  for (const tx of existing) {
    byNaturalKey.set(`${tx.type}|${tx.amount}|${tx.occurredOn ?? ""}|${tx.description.trim().toLowerCase()}`, tx);
  }
  const out: SuspectedDuplicate[] = [];
  for (const row of rows) {
    const key = `${row.type}|${row.amount}|${row.occurredOn ?? ""}|${row.description.trim().toLowerCase()}`;
    const match = byNaturalKey.get(key);
    if (match) {
      out.push({
        row: row.row, type: row.type, amount: row.amount,
        occurredOn: row.occurredOn, description: row.description,
        existingDescription: match.description,
      });
    }
  }
  return out;
}

/** Uniform message for foreign and nonexistent references (no existence oracle). */
export const FINANCE_REFERENCE_NOT_FOUND_MESSAGE = "Linked entity was not found in your workspace.";

interface FinanceReferences {
  accountId?: string | null;
  relatedAccountId?: string | null;
  categoryId?: string | null;
  debtId?: string | null;
  goalId?: string | null;
  recurringRuleId?: string | null;
  paymentMethodId?: string | null;
}

/**
 * Verifies every referenced row belongs to the caller. Foreign and
 * nonexistent ids fail identically so nothing confirms another user's
 * record exists.
 */
async function assertReferencesOwned(userId: string, tx: DbExecutor, refs: FinanceReferences): Promise<void> {
  const checks: Array<[string | null | undefined, typeof financeAccounts | typeof financeCategories | typeof financeDebts | typeof financeGoals | typeof financeRecurringRules | typeof financePaymentMethods]> = [
    [refs.accountId, financeAccounts],
    [refs.relatedAccountId, financeAccounts],
    [refs.categoryId, financeCategories],
    [refs.debtId, financeDebts],
    [refs.goalId, financeGoals],
    [refs.recurringRuleId, financeRecurringRules],
    [refs.paymentMethodId, financePaymentMethods],
  ];
  for (const [id, table] of checks) {
    if (!id) continue;
    const [row] = await tx.select({ id: table.id }).from(table)
      .where(and(eq(table.id, id), eq(table.userId, userId)))
      .limit(1);
    if (!row) throw new ValidationError(FINANCE_REFERENCE_NOT_FOUND_MESSAGE);
  }
}

export const financeRepository = {
  async getPreferences(userId: string): Promise<FinancePreferences> {
    const rows = await db.select().from(financePreferences).where(eq(financePreferences.userId, userId)).limit(1);
    const row = rows[0];
    if (row) return toPreferences(row);
    const now = new Date();
    const [inserted] = await db.insert(financePreferences).values({
      userId,
      currency: FINANCE_DEFAULT_CURRENCY,
      startingBalance: 0,
      currentBalanceAnchor: 0,
      budgetAnchorDay: null,
      createdAt: now,
      updatedAt: now,
    }).returning();
    return toPreferences(inserted!);
  },

  async updatePreferences(userId: string, patch: { currency?: string; startingBalance?: number; currentBalanceAnchor?: number; budgetAnchorDay?: number | null }): Promise<FinancePreferences> {
    await this.getPreferences(userId);
    const now = new Date();
    await db.update(financePreferences).set({
      ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
      ...(patch.startingBalance !== undefined ? { startingBalance: patch.startingBalance } : {}),
      ...(patch.currentBalanceAnchor !== undefined ? { currentBalanceAnchor: patch.currentBalanceAnchor } : {}),
      ...(patch.budgetAnchorDay !== undefined ? { budgetAnchorDay: patch.budgetAnchorDay } : {}),
      updatedAt: now,
    }).where(eq(financePreferences.userId, userId));
    return this.getPreferences(userId);
  },

  async getSummary(userId: string): Promise<FinanceSummary> {
    // Read one ledger snapshot; a summary read must not create preferences.
    const [[prefs], accounts, recurring, transfers] = await db.batch([
      db.select({ currency: financePreferences.currency }).from(financePreferences).where(eq(financePreferences.userId, userId)),
      db.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
      db.select().from(financeRecurringRules).where(and(eq(financeRecurringRules.userId, userId), eq(financeRecurringRules.isActive, true))),
      db.selectDistinct({ from: financeTransactions.accountId, to: financeTransactions.relatedAccountId }).from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), inArray(financeTransactions.type, ["transfer", "savings_allocation"]), isNotNull(financeTransactions.relatedAccountId))),
    ]);
    if (!accounts.length) return { state: "no-accounts" };

    const currency = (prefs?.currency ?? FINANCE_DEFAULT_CURRENCY).trim().toUpperCase();
    const codes = new Map(accounts.map((account) => [account.id, account.currency.trim().toUpperCase()]));
    const excludedCurrencies = [...new Set([...codes.values()].filter((code) => code !== currency))].sort();
    const reportingAccounts = accounts.filter((account) => codes.get(account.id) === currency);
    if (!reportingAccounts.length) return { state: "no-reporting-accounts", currency, excludedCurrencies };
    // Ledger replay records one amount on both sides; there is no FX rate or second amount to verify.
    if (transfers.some(({ from, to }) => {
      const fromCode = codes.get(from);
      const toCode = to ? codes.get(to) : undefined;
      return fromCode !== toCode && (fromCode === currency || toCode === currency);
    })) return { state: "unavailable" };

    const today = new Date().toISOString().slice(0, 10);
    const horizon = addDaysToDateKey(today, 30);
    const upcoming = recurring.filter((r) => {
      if (r.nextRunDate < today || r.nextRunDate > horizon) return false;
      if (r.endDate && r.endDate < r.nextRunDate) return false;
      return ["expense", "loan_repayment", "interest"].includes(r.type);
    });
    // An obligation without an owned account has no trustworthy currency.
    if (upcoming.some((rule) => !codes.has(rule.accountId))) return { state: "unavailable" };
    const reportingObligations = upcoming.filter((rule) => codes.get(rule.accountId) === currency);
    if (reportingAccounts.some((account) => !Number.isSafeInteger(account.currentBalance)) ||
        reportingObligations.some((rule) => !Number.isSafeInteger(rule.amount) || rule.amount <= 0)) {
      return { state: "unavailable" };
    }

    const allAccountBalance = reportingAccounts.reduce((sum, account) => sum + account.currentBalance, 0);
    const liquidBalance = reportingAccounts.filter(isLiquidFinanceAccount).reduce((sum, account) => sum + account.currentBalance, 0);
    const upcomingObligations30d = reportingObligations.reduce((sum, rule) => sum + rule.amount, 0);
    const liquidAfterObligations = liquidBalance - upcomingObligations30d;
    if (![allAccountBalance, liquidBalance, upcomingObligations30d, liquidAfterObligations].every(Number.isSafeInteger)) {
      return { state: "unavailable" };
    }
    return {
      state: "available",
      currency,
      allAccountBalance,
      liquidBalance,
      upcomingObligations30d,
      liquidAfterObligations,
      upcomingCount: reportingObligations.length,
      excludedCurrencies,
    };
  },

  async getBootstrap(
    userId: string,
    period: FinancePeriod = "monthly",
    month?: string
  ): Promise<FinanceBootstrap> {
    const [accountRows, categoryRows, transactionRows, budgetRows, goalRows, debtRows, recurringRows, batchRows] =
      await Promise.all([
        db.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
        db.select().from(financeCategories).where(eq(financeCategories.userId, userId)),
        db.select().from(financeTransactions).where(eq(financeTransactions.userId, userId)),
        db.select().from(financeBudgets).where(eq(financeBudgets.userId, userId)),
        db.select().from(financeGoals).where(eq(financeGoals.userId, userId)),
        db.select().from(financeDebts).where(eq(financeDebts.userId, userId)),
        db.select().from(financeRecurringRules).where(eq(financeRecurringRules.userId, userId)),
        db.select().from(financeImportBatches).where(eq(financeImportBatches.userId, userId)),
      ]);
    const accounts = accountRows.map(toAccount);
    const categories = categoryRows.map(toCategory);
    const transactions = transactionRows.map(toTransaction);
    const budgets = budgetRows.map(toBudget);
    const goals = goalRows.map(toGoal);
    const debts = debtRows.map(toDebt);
    const recurring = recurringRows.map(toRecurring);
    const selectedMonth = month ?? currentFinanceMonth();
    const now = financeMonthNow(selectedMonth);
    const common = { period, accounts, categories, transactions, budgets, goals, debts, recurring };
    return {
      ...common,
      importBatches: batchRows.map(toBatch),
      overview: buildFinanceOverview({ ...common, now }),
      reports: buildFinanceReports({ ...common, now }),
      monthPage: buildFinanceMonthPage({
        accounts, debts, goals, transactions, month: selectedMonth,
      }),
    };
  },

  async seedWorkbook(userId: string): Promise<{ seeded: boolean; rowCount: number }> {
    const seed = buildWorkbookSeed();
    const existing = await db.select({ id: financeTransactions.id })
      .from(financeTransactions).where(eq(financeTransactions.userId, userId)).limit(1);
    if (existing.length > 0) return { seeded: false, rowCount: seed.rowCount };
    await db.transaction(async (tx) => insertSeed(userId, seed, tx));
    return { seeded: true, rowCount: seed.rowCount };
  },

  async create(userId: string, resource: string, raw: unknown, options?: { idempotencyKey?: string | null }): Promise<FinanceCreateResult> {
    const idempotencyKey = resource === "transactions" ? options?.idempotencyKey ?? null : null;
    try {
      return await db.transaction(async (tx) => {
      switch (resource) {
        case "accounts": {
          const input = raw as CreateFinanceAccountInput;
          const id = ulid();
          await tx.insert(financeAccounts).values({
            id, userId, name: input.name, type: input.type, currency: input.currency,
            openingBalance: input.openingBalance, currentBalance: input.openingBalance,
            isSample: false, createdAt: new Date(), updatedAt: new Date(),
          });
          return { id, resource };
        }
        case "categories": {
          const input = raw as CreateFinanceCategoryInput;
          const id = ulid();
          await tx.insert(financeCategories).values({ id, userId, ...input });
          return { id, resource };
        }
        case "transactions": {
          const input = raw as CreateFinanceTransactionInput;
          if (idempotencyKey) {
            const hash = fingerprintFromInput(input);
            const [existing] = await tx.select().from(financeTransactions)
              .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.idempotencyKey, idempotencyKey)))
              .limit(1);
            if (existing) {
              if (existing.idempotencyHash !== hash) {
                throw new DalError(IDEMPOTENCY_REUSE_MESSAGE, "IDEMPOTENCY_KEY_REUSE", 409);
              }
              return { id: existing.id, resource, replayed: true };
            }
            await assertReferencesOwned(userId, tx, input);
            if (input.type === "transfer" && input.relatedAccountId === input.accountId) {
              throw new ValidationError("Transfer source and destination must be different accounts.");
            }
            await assertRepaymentWithinOutstanding(userId, tx, input);
            const id = ulid();
            await tx.insert(financeTransactions).values({
              ...input,
              id, userId,
              occurredAt: input.occurredAt ? new Date(input.occurredAt) : null,
              tags: input.tags ?? [],
              idempotencyKey, idempotencyHash: hash,
              createdAt: new Date(), updatedAt: new Date(),
            });
            await rederiveBalances(userId, tx);
            const warnings = await savingsTargetWarnings(tx, userId, input.goalId);
            return { id, resource, ...(warnings.length ? { warnings } : {}) };
          }
          await assertReferencesOwned(userId, tx, input);
          if (input.type === "transfer" && input.relatedAccountId === input.accountId) {
            throw new ValidationError("Transfer source and destination must be different accounts.");
          }
          await assertRepaymentWithinOutstanding(userId, tx, input);
          const id = ulid();
          await tx.insert(financeTransactions).values({
            ...input,
            id, userId,
            occurredAt: input.occurredAt ? new Date(input.occurredAt) : null,
            tags: input.tags ?? [],
            createdAt: new Date(), updatedAt: new Date(),
          });
          await rederiveBalances(userId, tx);
          const warnings = await savingsTargetWarnings(tx, userId, input.goalId);
          return { id, resource, ...(warnings.length ? { warnings } : {}) };
        }
        case "budgets": {
          const input = raw as CreateFinanceBudgetInput;
          await assertReferencesOwned(userId, tx, { categoryId: input.categoryId });
          const id = ulid();
          await tx.insert(financeBudgets).values({ id, userId, ...input });
          return { id, resource };
        }
        case "goals": {
          const input = raw as CreateFinanceGoalInput;
          const id = ulid();
          await tx.insert(financeGoals).values({
            id, userId, ...input, currentSaved: input.openingSaved,
            createdAt: new Date(), updatedAt: new Date(),
          });
          return { id, resource };
        }
        case "debts": {
          const input = raw as CreateFinanceDebtInput;
          const id = ulid();
          await tx.insert(financeDebts).values({
            id, userId, ...input,
            outstandingBalance: input.originalAmount,
            totalPrincipalPaid: 0, totalInterestPaid: 0,
            createdAt: new Date(), updatedAt: new Date(),
          });
          await rederiveBalances(userId, tx);
          return { id, resource };
        }
        case "recurring": {
          const input = raw as CreateFinanceRecurringInput;
          await assertReferencesOwned(userId, tx, input);
          if (input.type === "transfer" && input.relatedAccountId && input.relatedAccountId === input.accountId) {
            throw new ValidationError("Transfer source and destination must be different accounts.");
          }
          const id = ulid();
          await tx.insert(financeRecurringRules).values({ id, userId, ...input, createdAt: new Date() });
          return { id, resource };
        }
        default:
          throw new ValidationError("Unknown finance resource.");
      }
      });
    } catch (error) {
      // Lost an idempotency race: the winner's row is committed; return it.
      if (idempotencyKey && resource === "transactions" && isUniqueViolation(error)) {
        const [winner] = await db.select().from(financeTransactions)
          .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.idempotencyKey, idempotencyKey)))
          .limit(1);
        if (winner) {
          if (winner.idempotencyHash !== fingerprintFromInput(raw as CreateFinanceTransactionInput)) {
            throw new DalError(IDEMPOTENCY_REUSE_MESSAGE, "IDEMPOTENCY_KEY_REUSE", 409);
          }
          return { id: winner.id, resource, replayed: true };
        }
      }
      throw error;
    }
  },

  async update(userId: string, resource: string, id: string, data: Record<string, unknown>): Promise<FinanceCreateResult> {
    return db.transaction(async (tx) => {
      const patch = resourcePatch(resource, data) as Record<string, never>;
      const beforeTx = resource === "transactions"
        ? (await tx.select().from(financeTransactions).where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId))).limit(1))[0]
        : undefined;
      let updated: Array<{ id: string }> = [];
      switch (resource) {
        case "accounts":
          updated = await tx.update(financeAccounts).set({ ...patch, updatedAt: new Date() })
            .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, userId))).returning({ id: financeAccounts.id });
          break;
        case "categories":
          updated = await tx.update(financeCategories).set(patch)
            .where(and(eq(financeCategories.id, id), eq(financeCategories.userId, userId))).returning({ id: financeCategories.id });
          break;
        case "transactions":
          updated = await tx.update(financeTransactions).set({ ...patch, updatedAt: new Date() })
            .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId))).returning({ id: financeTransactions.id });
          break;
        case "budgets":
          updated = await tx.update(financeBudgets).set(patch)
            .where(and(eq(financeBudgets.id, id), eq(financeBudgets.userId, userId))).returning({ id: financeBudgets.id });
          break;
        case "goals":
          updated = await tx.update(financeGoals).set({ ...patch, updatedAt: new Date() })
            .where(and(eq(financeGoals.id, id), eq(financeGoals.userId, userId))).returning({ id: financeGoals.id });
          break;
        case "debts":
          updated = await tx.update(financeDebts).set({ ...patch, updatedAt: new Date() })
            .where(and(eq(financeDebts.id, id), eq(financeDebts.userId, userId))).returning({ id: financeDebts.id });
          break;
        case "recurring":
          updated = await tx.update(financeRecurringRules).set(patch)
            .where(and(eq(financeRecurringRules.id, id), eq(financeRecurringRules.userId, userId))).returning({ id: financeRecurringRules.id });
          break;
        default:
          throw new ValidationError("Unknown finance resource.");
      }
      if (updated.length === 0) throw new NotFoundError("Record not found.");
      if (resource === "transactions") {
        const [row] = await tx.select().from(financeTransactions)
          .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId))).limit(1);
        if (row) {
          await assertReferencesOwned(userId, tx, row);
          if (row.type === "transfer" && row.relatedAccountId && row.relatedAccountId === row.accountId) {
            throw new ValidationError("Transfer source and destination must be different accounts.");
          }
          await assertRepaymentWithinOutstanding(
            userId, tx, row,
            beforeTx && beforeTx.type === "loan_repayment" && beforeTx.debtId === row.debtId ? beforeTx.amount : 0
          );
        }
      } else if (resource === "recurring") {
        const [row] = await tx.select().from(financeRecurringRules)
          .where(and(eq(financeRecurringRules.id, id), eq(financeRecurringRules.userId, userId))).limit(1);
        if (row) {
          await assertReferencesOwned(userId, tx, row);
          if (row.type === "transfer" && row.relatedAccountId && row.relatedAccountId === row.accountId) {
            throw new ValidationError("Transfer source and destination must be different accounts.");
          }
        }
      } else if (resource === "budgets") {
        const [row] = await tx.select().from(financeBudgets)
          .where(and(eq(financeBudgets.id, id), eq(financeBudgets.userId, userId))).limit(1);
        if (row) await assertReferencesOwned(userId, tx, { categoryId: row.categoryId });
      }
      if (resource === "transactions" || resource === "debts" || resource === "accounts") {
        await rederiveBalances(userId, tx);
      }
      if (resource === "transactions") {
        const [row] = await tx.select().from(financeTransactions)
          .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId))).limit(1);
        const warnings = await savingsTargetWarnings(tx, userId, row?.goalId);
        return { id, resource, ...(warnings.length ? { warnings } : {}) };
      }
      return { id, resource };
    });
  },

  async remove(userId: string, resource: string, id: string): Promise<void> {
    await db.transaction(async (tx) => {
      let deleted = 0;
      switch (resource) {
        case "accounts":
          deleted = (await tx.delete(financeAccounts).where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, userId))).returning({ id: financeAccounts.id })).length;
          break;
        case "categories":
          deleted = (await tx.delete(financeCategories).where(and(eq(financeCategories.id, id), eq(financeCategories.userId, userId))).returning({ id: financeCategories.id })).length;
          break;
        case "transactions":
          deleted = (await tx.delete(financeTransactions).where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId))).returning({ id: financeTransactions.id })).length;
          break;
        case "budgets":
          deleted = (await tx.delete(financeBudgets).where(and(eq(financeBudgets.id, id), eq(financeBudgets.userId, userId))).returning({ id: financeBudgets.id })).length;
          break;
        case "goals":
          deleted = (await tx.delete(financeGoals).where(and(eq(financeGoals.id, id), eq(financeGoals.userId, userId))).returning({ id: financeGoals.id })).length;
          break;
        case "debts":
          deleted = (await tx.delete(financeDebts).where(and(eq(financeDebts.id, id), eq(financeDebts.userId, userId))).returning({ id: financeDebts.id })).length;
          break;
        case "recurring":
          deleted = (await tx.delete(financeRecurringRules).where(and(eq(financeRecurringRules.id, id), eq(financeRecurringRules.userId, userId))).returning({ id: financeRecurringRules.id })).length;
          break;
        default:
          throw new ValidationError("Unknown finance resource.");
      }
      if (deleted === 0) throw new NotFoundError("Record not found.");
      if (resource === "transactions" || resource === "debts" || resource === "accounts") {
        await rederiveBalances(userId, tx);
      }
    });
  },

  async importRows(userId: string, input: FinanceImportCommitInput): Promise<{ imported: number; batchId: string; suspectedDuplicates: SuspectedDuplicate[] }> {
    const ready = input.rows.filter(isFinanceImportRowReady);
    if (!ready.length) throw new ValidationError("No workbook rows are ready to import.");

    // Exact re-imports (same file hash) are blocked unless explicitly confirmed.
    if (input.fileHash && !input.confirmExactDuplicate) {
      const [prior] = await db.select().from(financeImportBatches)
        .where(and(eq(financeImportBatches.userId, userId), eq(financeImportBatches.fileHash, input.fileHash)))
        .limit(1);
      if (prior) {
        throw new DalError(
          "This exact workbook was already imported. Confirm the re-import if you really want to add these rows again.",
          "EXACT_DUPLICATE_IMPORT",
          409,
        );
      }
    }

    const suspected = await suspectedDuplicates(userId, db, ready);

    return db.transaction(async (tx) => {
      const batchId = ulid();
      await tx.insert(financeImportBatches).values({
        id: batchId, userId, fileName: input.fileName, fileHash: input.fileHash ?? null, rowCount: input.rows.length,
        issueCount: input.rows.reduce((sum, row) => sum + row.issues.length, 0),
        status: "imported", createdAt: new Date(),
      });
      const { cashId, savingsId } = await resolveImportAccounts(userId, tx);
      let debtId: string | null = null;
      const now = new Date();
      let imported = 0;
      for (const row of ready) {
        const kind: FinanceCategoryKind = row.type === "income" ? "income" : row.type === "savings_allocation" ? "savings" : "expense";
        const categoryId = await resolveCategoryId(userId, row.category, kind, tx);
        if ((row.type === "loan_received" || row.type === "loan_repayment") && !debtId) {
          debtId = await resolveImportDebt(userId, tx);
        }
        const relatedAccountId = row.type === "savings_allocation" ? savingsId : null;
        // Import rows resolve their references server-side; assert ownership
        // of the resolved rows before writing (defense in depth).
        await assertReferencesOwned(userId, tx, { accountId: cashId, relatedAccountId, categoryId, debtId: row.type === "loan_received" || row.type === "loan_repayment" ? debtId : null });
        const inserted = await tx.insert(financeTransactions).values({
          id: `import:${batchId}:${row.row}:${row.description}`,
          userId,
          accountId: cashId,
          relatedAccountId,
          type: row.type,
          categoryId,
          subcategory: null,
          amount: row.amount,
          occurredOn: row.occurredOn,
          occurredAt: row.occurredAt === null ? null : new Date(row.occurredAt),
          datePrecision: row.datePrecision,
          description: row.description,
          merchant: row.merchant,
          notes: row.issues.length ? `${row.issues.map((issue) => issue.message).join(" ")}` : null,
          tags: [],
          source: "import",
          importBatchId: batchId,
          importRowKey: `${row.sourceSheet ?? "file"}:${row.row}:${row.category ?? row.description}`,
          debtId: row.type === "loan_received" || row.type === "loan_repayment" ? debtId : null,
          goalId: null,
          recurringRuleId: null,
          createdAt: now,
          updatedAt: now,
        }).onConflictDoNothing().returning({ id: financeTransactions.id });
        imported += inserted.length;
      }
      await rederiveBalances(userId, tx);
      return { imported, batchId, suspectedDuplicates: suspected };
    });
  },

  async listPaymentMethods(userId: string): Promise<FinancePaymentMethod[]> {
    const rows = await db.select().from(financePaymentMethods).where(eq(financePaymentMethods.userId, userId));
    return rows.map(toPaymentMethod).sort((a,b)=>a.name.localeCompare(b.name));
  },
  async createPaymentMethod(userId: string, input: { name: string; type?: FinancePaymentMethod["type"]; details?: string | null; isDefault?: boolean }): Promise<FinancePaymentMethod> {
    const now = new Date();
    const [row] = await db.insert(financePaymentMethods).values({
      id: ulid(), userId, name: input.name.trim(), type: input.type ?? "other",
      details: input.details?.trim() || null, isDefault: input.isDefault ?? false, createdAt: now, updatedAt: now,
    }).returning();
    return toPaymentMethod(row!);
  },
  async updatePaymentMethod(userId: string, id: string, patch: Partial<{ name: string; type: FinancePaymentMethod["type"]; details: string | null; isDefault: boolean; archivedAt: number | null }>): Promise<FinancePaymentMethod> {
    const existing = await db.select().from(financePaymentMethods).where(and(eq(financePaymentMethods.userId, userId), eq(financePaymentMethods.id, id))).limit(1);
    if (!existing[0]) throw new NotFoundError("Payment method not found.");
    const now = new Date();
    await db.update(financePaymentMethods).set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.details !== undefined ? { details: patch.details?.trim() || null } : {}),
      ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
      ...(patch.archivedAt !== undefined ? { archivedAt: patch.archivedAt ? new Date(patch.archivedAt) : null } : {}),
      updatedAt: now,
    }).where(and(eq(financePaymentMethods.userId, userId), eq(financePaymentMethods.id, id)));
    const [row] = await db.select().from(financePaymentMethods).where(and(eq(financePaymentMethods.userId, userId), eq(financePaymentMethods.id, id))).limit(1);
    return toPaymentMethod(row!);
  },
  async deletePaymentMethod(userId: string, id: string): Promise<void> {
    const res = await db.delete(financePaymentMethods).where(and(eq(financePaymentMethods.userId, userId), eq(financePaymentMethods.id, id))).returning({ id: financePaymentMethods.id });
    if (!res[0]) throw new NotFoundError("Payment method not found.");
  },

  async listSubscriptions(userId: string): Promise<FinanceSubscription[]> {
    const rows = await db.select().from(financeSubscriptions).where(eq(financeSubscriptions.userId, userId));
    return rows.map(toSubscription).sort((a,b)=>a.nextDueDate.localeCompare(b.nextDueDate));
  },
  async createSubscription(userId: string, input: { name: string; amount: number; currency?: string; cadence?: FinanceSubscription["cadence"]; nextDueDate: string; endDate?: string | null; accountId?: string | null; paymentMethodId?: string | null; categoryId?: string | null; notes?: string | null; isActive?: boolean }): Promise<FinanceSubscription> {
    await assertReferencesOwned(userId, db, input);
    const now = new Date();
    const [row] = await db.insert(financeSubscriptions).values({
      id: ulid(), userId, name: input.name.trim(), amount: input.amount,
      currency: input.currency ?? FINANCE_DEFAULT_CURRENCY, cadence: input.cadence ?? "monthly",
      nextDueDate: input.nextDueDate, endDate: input.endDate ?? null,
      accountId: input.accountId ?? null, paymentMethodId: input.paymentMethodId ?? null, categoryId: input.categoryId ?? null,
      notes: input.notes?.trim() || null, isActive: input.isActive ?? true, createdAt: now, updatedAt: now,
    }).returning();
    return toSubscription(row!);
  },
  async updateSubscription(userId: string, id: string, patch: Partial<{ name: string; amount: number; currency: string; cadence: FinanceSubscription["cadence"]; nextDueDate: string; endDate: string | null; accountId: string | null; paymentMethodId: string | null; categoryId: string | null; notes: string | null; isActive: boolean }>): Promise<FinanceSubscription> {
    const existing = await db.select().from(financeSubscriptions).where(and(eq(financeSubscriptions.userId, userId), eq(financeSubscriptions.id, id))).limit(1);
    if (!existing[0]) throw new NotFoundError("Subscription not found.");
    await assertReferencesOwned(userId, db, {
      accountId: patch.accountId,
      paymentMethodId: patch.paymentMethodId,
      categoryId: patch.categoryId,
    });
    const now = new Date();
    await db.update(financeSubscriptions).set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.amount !== undefined ? { amount: patch.amount } : {}),
      ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
      ...(patch.cadence !== undefined ? { cadence: patch.cadence } : {}),
      ...(patch.nextDueDate !== undefined ? { nextDueDate: patch.nextDueDate } : {}),
      ...(patch.endDate !== undefined ? { endDate: patch.endDate } : {}),
      ...(patch.accountId !== undefined ? { accountId: patch.accountId } : {}),
      ...(patch.paymentMethodId !== undefined ? { paymentMethodId: patch.paymentMethodId } : {}),
      ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes?.trim() || null } : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
      updatedAt: now,
    }).where(and(eq(financeSubscriptions.userId, userId), eq(financeSubscriptions.id, id)));
    const [row] = await db.select().from(financeSubscriptions).where(and(eq(financeSubscriptions.userId, userId), eq(financeSubscriptions.id, id))).limit(1);
    return toSubscription(row!);
  },
  async deleteSubscription(userId: string, id: string): Promise<void> {
    const res = await db.delete(financeSubscriptions).where(and(eq(financeSubscriptions.userId, userId), eq(financeSubscriptions.id, id))).returning({ id: financeSubscriptions.id });
    if (!res[0]) throw new NotFoundError("Subscription not found.");
  },

  async exportData(userId: string): Promise<FinanceBackupInput> {
    const [bootstrap, prefs, paymentMethodRows, subscriptionRows] = await Promise.all([
      this.getBootstrap(userId),
      this.getPreferences(userId),
      db.select().from(financePaymentMethods).where(eq(financePaymentMethods.userId, userId)),
      db.select().from(financeSubscriptions).where(eq(financeSubscriptions.userId, userId)),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      currency: prefs.currency || FINANCE_DEFAULT_CURRENCY,
      accounts: bootstrap.accounts.map(withoutUserId),
      categories: bootstrap.categories.map(withoutUserId),
      transactions: bootstrap.transactions.map(withoutUserId),
      budgets: bootstrap.budgets.map(withoutUserId),
      goals: bootstrap.goals.map(withoutUserId),
      debts: bootstrap.debts.map(withoutUserId),
      recurring: bootstrap.recurring.map(withoutUserId),
      preferences: {
        currency: prefs.currency,
        startingBalance: prefs.startingBalance,
        currentBalanceAnchor: prefs.currentBalanceAnchor,
        budgetAnchorDay: prefs.budgetAnchorDay,
      },
      paymentMethods: paymentMethodRows.map((r) => ({ id: r.id, name: r.name, type: r.type, details: r.details ?? null, isDefault: r.isDefault, archivedAt: r.archivedAt?.getTime() ?? null, createdAt: r.createdAt.getTime(), updatedAt: r.updatedAt.getTime() })),
      subscriptions: subscriptionRows.map((r) => ({ id: r.id, name: r.name, amount: r.amount, currency: r.currency, cadence: r.cadence, nextDueDate: r.nextDueDate, endDate: r.endDate ?? null, accountId: r.accountId ?? null, paymentMethodId: r.paymentMethodId ?? null, categoryId: r.categoryId ?? null, notes: r.notes ?? null, isActive: r.isActive, createdAt: r.createdAt.getTime(), updatedAt: r.updatedAt.getTime() })),
    };
  },

  async deleteAllForUser(userId: string, executor: DbExecutor = db): Promise<void> {
    await executor.delete(financeTransactions).where(eq(financeTransactions.userId, userId));
    await executor.delete(financeRecurringRules).where(eq(financeRecurringRules.userId, userId));
    await executor.delete(financeSubscriptions).where(eq(financeSubscriptions.userId, userId));
    await executor.delete(financeBudgets).where(eq(financeBudgets.userId, userId));
    await executor.delete(financeDebts).where(eq(financeDebts.userId, userId));
    await executor.delete(financeGoals).where(eq(financeGoals.userId, userId));
    await executor.delete(financePaymentMethods).where(eq(financePaymentMethods.userId, userId));
    await executor.delete(financeCategories).where(eq(financeCategories.userId, userId));
    await executor.delete(financeAccounts).where(eq(financeAccounts.userId, userId));
    await executor.delete(financeImportBatches).where(eq(financeImportBatches.userId, userId));
    await executor.delete(financePreferences).where(eq(financePreferences.userId, userId));
  },

  async restoreData(userId: string, payload: FinanceBackupInput, executor: DbExecutor = db): Promise<void> {
    const now = new Date();
    await this.deleteAllForUser(userId, executor);
    await insertInBatches(payload.accounts, async (batch) => {
      await executor.insert(financeAccounts).values(batch.map((account) => ({
        ...account, userId, createdAt: now, updatedAt: now,
      })));
    });
    await insertInBatches(payload.categories, async (batch) => {
      await executor.insert(financeCategories).values(batch.map((category) => ({ ...category, userId })));
    });
    await executor.insert(financeImportBatches).values({
      id: ulid(), userId, fileName: "restored-finance-backup", rowCount: payload.transactions.length,
      issueCount: 0, status: "imported", createdAt: now,
    });
    await insertInBatches(payload.debts, async (batch) => {
      await executor.insert(financeDebts).values(batch.map((debt) => ({
        ...debt, userId, createdAt: now, updatedAt: now,
      })));
    });
    await insertInBatches(payload.goals, async (batch) => {
      await executor.insert(financeGoals).values(batch.map((goal) => ({
        ...goal, userId, createdAt: now, updatedAt: now,
      })));
    });
    await insertInBatches(payload.budgets, async (batch) => {
      await executor.insert(financeBudgets).values(batch.map((budget) => ({ ...budget, userId })));
    });
    await insertInBatches(payload.recurring, async (batch) => {
      await executor.insert(financeRecurringRules).values(batch.map((rule) => ({ ...rule, userId, createdAt: now })));
    });
    await insertInBatches(payload.transactions, async (batch) => {
      await executor.insert(financeTransactions).values(batch.map((transaction) => ({
        ...transaction,
        userId,
        occurredAt: transaction.occurredAt ? new Date(transaction.occurredAt) : null,
        importBatchId: null,
        createdAt: now,
        updatedAt: now,
      })));
    });
    if (payload.preferences) {
      await executor.insert(financePreferences).values({
        userId,
        currency: payload.preferences.currency,
        startingBalance: payload.preferences.startingBalance,
        currentBalanceAnchor: payload.preferences.currentBalanceAnchor,
        budgetAnchorDay: payload.preferences.budgetAnchorDay ?? null,
        createdAt: now,
        updatedAt: now,
      });
    }
    await insertInBatches(payload.paymentMethods ?? [], async (batch) => {
      await executor.insert(financePaymentMethods).values(batch.map((m) => ({
        id: m.id, userId, name: m.name, type: m.type, details: m.details ?? null, isDefault: m.isDefault ?? false,
        archivedAt: m.archivedAt ? new Date(m.archivedAt) : null, createdAt: now, updatedAt: now,
      })));
    });
    await insertInBatches(payload.subscriptions ?? [], async (batch) => {
      await executor.insert(financeSubscriptions).values(batch.map((s) => ({
        id: s.id, userId, name: s.name, amount: s.amount, currency: s.currency, cadence: s.cadence,
        nextDueDate: s.nextDueDate, endDate: s.endDate ?? null, accountId: s.accountId ?? null,
        paymentMethodId: s.paymentMethodId ?? null, categoryId: s.categoryId ?? null, notes: s.notes ?? null,
        isActive: s.isActive ?? true, createdAt: now, updatedAt: now,
      })));
    });
    await rederiveBalances(userId, executor);
  },
};
