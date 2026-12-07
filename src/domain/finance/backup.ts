import { z } from "zod";
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_CATEGORY_KINDS,
  FINANCE_DATE_PRECISIONS,
  FINANCE_RECURRING_CADENCES,
  FINANCE_SOURCES,
  FINANCE_TRANSACTION_TYPES,
} from "./types";

const iso = z.string().datetime({ offset: true });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const money = z.number().int().nonnegative();
const positiveMoney = z.number().int().positive();
const text = z.string().min(1).max(200);
const nullableText = z.string().max(2000).nullable();

export const financeBackupSchema = z.object({
  exportedAt: iso,
  currency: z.string().min(3).max(8),
  accounts: z.array(z.object({
    id: text,
    name: text,
    type: z.enum(FINANCE_ACCOUNT_TYPES),
    currency: z.string().min(3).max(8),
    openingBalance: money,
    currentBalance: money,
    isSample: z.boolean(),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })).default([]),
  categories: z.array(z.object({
    id: text,
    name: text,
    kind: z.enum(FINANCE_CATEGORY_KINDS),
    position: z.number().int().nonnegative(),
    isActive: z.boolean(),
  })).default([]),
  transactions: z.array(z.object({
    id: text,
    accountId: text,
    relatedAccountId: text.nullable().default(null),
    type: z.enum(FINANCE_TRANSACTION_TYPES),
    categoryId: text.nullable().default(null),
    subcategory: nullableText.default(null),
    amount: positiveMoney,
    occurredOn: date.default(null),
    occurredAt: z.number().int().nonnegative().nullable().default(null),
    datePrecision: z.enum(FINANCE_DATE_PRECISIONS),
    description: text,
    merchant: nullableText.default(null),
    notes: nullableText.default(null),
    tags: z.array(z.string().max(160)).max(12).default([]),
    source: z.enum(FINANCE_SOURCES),
    importBatchId: text.nullable().default(null),
    importRowKey: text.nullable().default(null),
    debtId: text.nullable().default(null),
    goalId: text.nullable().default(null),
    recurringRuleId: text.nullable().default(null),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })).default([]),
  budgets: z.array(z.object({
    id: text,
    scope: z.enum(["overall", "category"]),
    categoryId: text.nullable().default(null),
    period: z.enum(["weekly", "monthly"]),
    amount: positiveMoney,
    rollover: z.boolean(),
    startDate: date.refine((value): value is string => value !== null, "Budget start date is required."),
    isActive: z.boolean(),
  })).default([]),
  goals: z.array(z.object({
    id: text,
    name: text,
    targetAmount: positiveMoney,
    openingSaved: money,
    currentSaved: money,
    targetDate: date.default(null),
    contributionFrequency: z.enum(FINANCE_RECURRING_CADENCES),
    contributionAmount: money,
    position: z.number().int().nonnegative(),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })).default([]),
  debts: z.array(z.object({
    id: text,
    lender: text,
    originalAmount: money,
    outstandingBalance: money,
    totalPrincipalPaid: money,
    totalInterestPaid: money,
    interestRateBps: z.number().int().nonnegative().max(100_000),
    loanDate: date.default(null),
    dueDate: date.default(null),
    status: z.enum(["open", "settled", "needs_details"]),
    notes: nullableText.default(null),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })).default([]),
  recurring: z.array(z.object({
    id: text,
    name: text,
    type: z.enum(FINANCE_TRANSACTION_TYPES),
    accountId: text,
    relatedAccountId: text.nullable().default(null),
    categoryId: text.nullable().default(null),
    amount: positiveMoney,
    cadence: z.enum(FINANCE_RECURRING_CADENCES),
    nextRunDate: date.refine((value): value is string => value !== null, "Recurring next run date is required."),
    endDate: date.default(null),
    isActive: z.boolean(),
    createdAt: z.number().int().nonnegative(),
  })).default([]),
  preferences: z.object({
    currency: z.string().min(3).max(8),
    startingBalance: z.number().int(),
    currentBalanceAnchor: z.number().int(),
    budgetAnchorDay: z.number().int().min(1).max(31).nullable().default(null),
  }).optional(),
  paymentMethods: z.array(z.object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(200),
    type: z.enum(["cash","bank","card","mobile_money","other"]),
    details: z.string().max(2000).nullable().default(null),
    isDefault: z.boolean().default(false),
    archivedAt: z.number().int().nonnegative().nullable().default(null),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })).default([]).optional(),
  subscriptions: z.array(z.object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(200),
    amount: z.number().int().positive(),
    currency: z.string().min(3).max(8),
    cadence: z.enum(["weekly","monthly","quarterly","yearly"]),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    accountId: z.string().min(1).max(200).nullable().default(null),
    paymentMethodId: z.string().min(1).max(200).nullable().default(null),
    categoryId: z.string().min(1).max(200).nullable().default(null),
    notes: z.string().max(2000).nullable().default(null),
    isActive: z.boolean().default(true),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })).default([]).optional(),
}).strict();

export type FinanceBackupInput = z.infer<typeof financeBackupSchema>;

export function validateFinanceBackupIntegrity(backup: FinanceBackupInput): string[] {
  const issues: string[] = [];
  const ids = new Map<string, number>();
  const collections = [
    ["accounts", backup.accounts],
    ["categories", backup.categories],
    ["transactions", backup.transactions],
    ["budgets", backup.budgets],
    ["goals", backup.goals],
    ["debts", backup.debts],
    ["recurring", backup.recurring],
  ] as const;
  for (const [label, items] of collections) {
    for (const item of items) {
      const key = `${label}:${item.id}`;
      ids.set(key, (ids.get(key) ?? 0) + 1);
    }
  }
  for (const [key, count] of ids) {
    if (count > 1) issues.push(`Finance backup contains duplicate ${key.split(":")[0]} records.`);
  }
  const accountIds = new Set(backup.accounts.map((account) => account.id));
  if (backup.transactions.some((transaction) => !accountIds.has(transaction.accountId))) {
    issues.push("Finance backup contains a transaction for an unknown account.");
  }
  const categoryIds = new Set(backup.categories.map((category) => category.id));
  if (backup.budgets.some((budget) => budget.categoryId && !categoryIds.has(budget.categoryId))) {
    issues.push("Finance backup contains a budget for an unknown category.");
  }
  return issues;
}
