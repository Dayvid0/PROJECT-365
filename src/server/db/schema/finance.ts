import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_CATEGORY_KINDS,
  FINANCE_DATE_PRECISIONS,
  FINANCE_RECURRING_CADENCES,
  FINANCE_SOURCES,
  FINANCE_TRANSACTION_TYPES,
} from "@/domain/finance/types";
import { users } from "./auth";

export const financeAccounts = sqliteTable(
  "finance_accounts",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: FINANCE_ACCOUNT_TYPES }).notNull(),
    currency: text("currency").notNull().default("UGX"),
    openingBalance: integer("opening_balance").notNull().default(0),
    currentBalance: integer("current_balance").notNull().default(0),
    isSample: integer("is_sample", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("finance_accounts_user_idx").on(table.userId)]
);

export const financeCategories = sqliteTable(
  "finance_categories",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", { enum: FINANCE_CATEGORY_KINDS }).notNull(),
    position: integer("position").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [index("finance_categories_user_idx").on(table.userId, table.position)]
);

export const financeImportBatches = sqliteTable(
  "finance_import_batches",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    fileHash: text("file_hash"),
    rowCount: integer("row_count").notNull().default(0),
    issueCount: integer("issue_count").notNull().default(0),
    status: text("status", { enum: ["preview", "imported", "rejected"] }).notNull().default("preview"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("finance_import_batches_user_idx").on(table.userId, table.createdAt),
    index("finance_import_batches_user_hash_idx").on(table.userId, table.fileHash),
  ]
);

export const financeGoals = sqliteTable(
  "finance_goals",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    targetAmount: integer("target_amount").notNull(),
    openingSaved: integer("opening_saved").notNull().default(0),
    currentSaved: integer("current_saved").notNull().default(0),
    targetDate: text("target_date"),
    contributionFrequency: text("contribution_frequency", { enum: FINANCE_RECURRING_CADENCES }).notNull().default("monthly"),
    contributionAmount: integer("contribution_amount").notNull().default(0),
    position: integer("position").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("finance_goals_user_idx").on(table.userId, table.position)]
);

export const financeDebts = sqliteTable(
  "finance_debts",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    lender: text("lender").notNull(),
    originalAmount: integer("original_amount").notNull().default(0),
    outstandingBalance: integer("outstanding_balance").notNull().default(0),
    totalPrincipalPaid: integer("total_principal_paid").notNull().default(0),
    totalInterestPaid: integer("total_interest_paid").notNull().default(0),
    interestRateBps: integer("interest_rate_bps").notNull().default(0),
    loanDate: text("loan_date"),
    dueDate: text("due_date"),
    status: text("status", { enum: ["open", "settled", "needs_details"] }).notNull().default("needs_details"),
    notes: text("notes"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("finance_debts_user_idx").on(table.userId, table.status)]
);

export const financeRecurringRules = sqliteTable(
  "finance_recurring_rules",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: FINANCE_TRANSACTION_TYPES }).notNull(),
    accountId: text("account_id").notNull().references(() => financeAccounts.id, { onDelete: "cascade" }),
    relatedAccountId: text("related_account_id").references(() => financeAccounts.id, { onDelete: "set null" }),
    categoryId: text("category_id").references(() => financeCategories.id, { onDelete: "set null" }),
    amount: integer("amount").notNull(),
    cadence: text("cadence", { enum: FINANCE_RECURRING_CADENCES }).notNull(),
    nextRunDate: text("next_run_date").notNull(),
    endDate: text("end_date"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("finance_recurring_user_idx").on(table.userId, table.nextRunDate)]
);

export const financeBudgets = sqliteTable(
  "finance_budgets",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope", { enum: ["overall", "category"] }).notNull(),
    categoryId: text("category_id").references(() => financeCategories.id, { onDelete: "cascade" }),
    period: text("period", { enum: ["weekly", "monthly"] }).notNull().default("monthly"),
    amount: integer("amount").notNull(),
    rollover: integer("rollover", { mode: "boolean" }).notNull().default(false),
    startDate: text("start_date").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [index("finance_budgets_user_idx").on(table.userId, table.period)]
);

export const financeTransactions = sqliteTable(
  "finance_transactions",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull().references(() => financeAccounts.id, { onDelete: "cascade" }),
    relatedAccountId: text("related_account_id").references(() => financeAccounts.id, { onDelete: "set null" }),
    type: text("type", { enum: FINANCE_TRANSACTION_TYPES }).notNull(),
    categoryId: text("category_id").references(() => financeCategories.id, { onDelete: "set null" }),
    subcategory: text("subcategory"),
    amount: integer("amount").notNull(),
    occurredOn: text("occurred_on"),
    occurredAt: integer("occurred_at", { mode: "timestamp_ms" }),
    datePrecision: text("date_precision", { enum: FINANCE_DATE_PRECISIONS }).notNull().default("day"),
    description: text("description").notNull(),
    merchant: text("merchant"),
    notes: text("notes"),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
    source: text("source", { enum: FINANCE_SOURCES }).notNull().default("manual"),
    importBatchId: text("import_batch_id").references(() => financeImportBatches.id, { onDelete: "set null" }),
    importRowKey: text("import_row_key"),
    debtId: text("debt_id").references(() => financeDebts.id, { onDelete: "set null" }),
    goalId: text("goal_id").references(() => financeGoals.id, { onDelete: "set null" }),
    recurringRuleId: text("recurring_rule_id").references(() => financeRecurringRules.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key"),
    idempotencyHash: text("idempotency_hash"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("finance_transactions_user_idx").on(table.userId),
    index("finance_transactions_user_date_idx").on(table.userId, table.occurredOn),
    index("finance_transactions_user_type_idx").on(table.userId, table.type),
    uniqueIndex("finance_transactions_import_row_uidx").on(table.userId, table.importBatchId, table.importRowKey),
    uniqueIndex("finance_transactions_idempotency_uidx").on(table.userId, table.idempotencyKey),
    check("finance_transactions_amount_check", sql`${table.amount} > 0`),
    check(
      "finance_transactions_date_precision_check",
      sql`(${table.datePrecision} <> 'unknown' OR (${table.occurredOn} IS NULL AND ${table.occurredAt} IS NULL))`
    ),
  ]
);

export type FinanceAccountRow = typeof financeAccounts.$inferSelect;
export type FinanceCategoryRow = typeof financeCategories.$inferSelect;
export type FinanceTransactionRow = typeof financeTransactions.$inferSelect;
export type FinanceBudgetRow = typeof financeBudgets.$inferSelect;
export type FinanceGoalRow = typeof financeGoals.$inferSelect;
export type FinanceDebtRow = typeof financeDebts.$inferSelect;
export type FinanceRecurringRow = typeof financeRecurringRules.$inferSelect;
export type FinanceImportBatchRow = typeof financeImportBatches.$inferSelect;

export const financePreferences = sqliteTable(
  "finance_preferences",
  {
    userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    currency: text("currency").notNull().default("UGX"),
    startingBalance: integer("starting_balance").notNull().default(0),
    currentBalanceAnchor: integer("current_balance_anchor").notNull().default(0),
    budgetAnchorDay: integer("budget_anchor_day"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    check(
      "finance_preferences_budget_anchor_day_check",
      sql`${table.budgetAnchorDay} IS NULL OR (${table.budgetAnchorDay} >= 1 AND ${table.budgetAnchorDay} <= 31)`
    ),
  ]
);

export type FinancePreferenceRow = typeof financePreferences.$inferSelect;

export const financePaymentMethods = sqliteTable(
  "finance_payment_methods",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: ["cash", "bank", "card", "mobile_money", "other"] }).notNull().default("other"),
    details: text("details"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("finance_payment_methods_user_idx").on(table.userId)]
);

export const financeSubscriptions = sqliteTable(
  "finance_subscriptions",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull().default("UGX"),
    cadence: text("cadence", { enum: FINANCE_RECURRING_CADENCES }).notNull().default("monthly"),
    nextDueDate: text("next_due_date").notNull(),
    endDate: text("end_date"),
    accountId: text("account_id").references(() => financeAccounts.id, { onDelete: "set null" }),
    paymentMethodId: text("payment_method_id").references(() => financePaymentMethods.id, { onDelete: "set null" }),
    categoryId: text("category_id").references(() => financeCategories.id, { onDelete: "set null" }),
    notes: text("notes"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("finance_subscriptions_user_idx").on(table.userId),
    index("finance_subscriptions_user_due_idx").on(table.userId, table.nextDueDate),
  ]
);

export type FinancePaymentMethodRow = typeof financePaymentMethods.$inferSelect;
export type FinanceSubscriptionRow = typeof financeSubscriptions.$inferSelect;
