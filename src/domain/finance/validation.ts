import { z } from "zod";
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_CATEGORY_KINDS,
  FINANCE_DATE_PRECISIONS,
  FINANCE_PERIODS,
  FINANCE_RECURRING_CADENCES,
  FINANCE_SOURCES,
  FINANCE_TRANSACTION_TYPES,
} from "./types";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD.")
  .refine((value) => {
    const time = new Date(`${value}T00:00:00Z`).getTime();
    return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
  }, "Date must be a real calendar date.");

const optionalIsoDate = isoDate.nullable().optional();
const money = z.number().int().nonnegative("Amount must be a whole currency unit.");
const positiveMoney = z.number().int().positive("Amount must be greater than zero.");
const shortText = z.string().trim().min(1).max(160);
const notes = z.string().trim().max(2000).nullable().optional();
const tags = z.array(shortText).max(12).default([]);

export const financePeriodSchema = z.object({
  period: z.enum(FINANCE_PERIODS).default("monthly"),
});

const financeMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be YYYY-MM.");

export const financeBootstrapQuerySchema = financePeriodSchema.extend({
  month: financeMonth.optional(),
});

export const createFinanceAccountSchema = z.object({
  name: shortText,
  type: z.enum(FINANCE_ACCOUNT_TYPES),
  currency: z.string().trim().min(3).max(8).default("UGX"),
  openingBalance: money.default(0),
}).strict();

export const updateFinanceAccountSchema = createFinanceAccountSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "No changes supplied."
);

export const createFinanceCategorySchema = z.object({
  name: shortText,
  kind: z.enum(FINANCE_CATEGORY_KINDS),
  position: z.number().int().min(0).max(10_000).default(0),
  isActive: z.boolean().default(true),
}).strict();

export const updateFinanceCategorySchema = createFinanceCategorySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "No changes supplied."
);

const financeTransactionFields = z.object({
  accountId: shortText,
  relatedAccountId: shortText.nullable().optional(),
  type: z.enum(FINANCE_TRANSACTION_TYPES),
  categoryId: shortText.nullable().optional(),
  subcategory: shortText.nullable().optional(),
  amount: positiveMoney,
  occurredOn: optionalIsoDate,
  occurredAt: z.number().int().nullable().optional(),
  datePrecision: z.enum(FINANCE_DATE_PRECISIONS).default("day"),
  description: shortText,
  merchant: shortText.nullable().optional(),
  notes,
  tags: tags.optional(),
  source: z.enum(FINANCE_SOURCES).default("manual"),
  debtId: shortText.nullable().optional(),
  goalId: shortText.nullable().optional(),
  recurringRuleId: shortText.nullable().optional(),
}).strict();

export const createFinanceTransactionSchema = financeTransactionFields.superRefine((value, context) => {
  if (value.datePrecision === "unknown" && (value.occurredOn || value.occurredAt)) {
    context.addIssue({ code: "custom", message: "An unknown date cannot include a date or time." });
  }
  if (value.datePrecision === "day" && (!value.occurredOn || value.occurredAt)) {
    context.addIssue({ code: "custom", message: "A day-precision record needs a date and no clock time." });
  }
  if (value.datePrecision === "minute" && value.occurredAt === null) {
    context.addIssue({ code: "custom", message: "A timed record needs an exact timestamp." });
  }
  if (value.type === "transfer" && !value.relatedAccountId) {
    context.addIssue({ code: "custom", message: "Transfers need a destination account." });
  }
  if (value.type === "savings_allocation" && !value.goalId && !value.relatedAccountId) {
    context.addIssue({ code: "custom", message: "Savings allocations need a goal or a destination account." });
  }
});

export const updateFinanceTransactionSchema = financeTransactionFields.partial()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.")
  .superRefine((value, context) => {
    if (value.datePrecision === "unknown" && (value.occurredOn || value.occurredAt)) {
      context.addIssue({ code: "custom", message: "An unknown date cannot include a date or time." });
    }
    if (value.datePrecision === "day" && "occurredOn" in value && !value.occurredOn) {
      context.addIssue({ code: "custom", message: "A day-precision record needs a date." });
    }
    if (value.type === "transfer" && "relatedAccountId" in value && !value.relatedAccountId) {
      context.addIssue({ code: "custom", message: "Transfers need a destination account." });
    }
    if (value.type === "savings_allocation" && "goalId" in value && !value.goalId && !value.relatedAccountId) {
      context.addIssue({ code: "custom", message: "Savings allocations need a goal or a destination account." });
    }
  });

const financeBudgetFields = z.object({
  scope: z.enum(["overall", "category"]),
  categoryId: shortText.nullable().optional(),
  period: z.enum(["weekly", "monthly"]).default("monthly"),
  amount: positiveMoney,
  rollover: z.boolean().default(false),
  startDate: isoDate,
  isActive: z.boolean().default(true),
}).strict();

export const createFinanceBudgetSchema = financeBudgetFields.refine(
  (value) => value.scope !== "category" || Boolean(value.categoryId),
  "Category budgets need a category."
);

export const updateFinanceBudgetSchema = financeBudgetFields.partial()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.")
  .refine(
    (value) => value.scope !== "category" || Boolean(value.categoryId),
    "Category budgets need a category."
  );

export const createFinanceGoalSchema = z.object({
  name: shortText,
  targetAmount: positiveMoney,
  openingSaved: money.default(0),
  targetDate: optionalIsoDate,
  contributionFrequency: z.enum(FINANCE_RECURRING_CADENCES).default("monthly"),
  contributionAmount: money.default(0),
  position: z.number().int().min(0).max(10_000).default(0),
}).strict();

export const updateFinanceGoalSchema = createFinanceGoalSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "No changes supplied."
);

const financeDebtFields = z.object({
  lender: shortText,
  originalAmount: money.default(0),
  interestRateBps: z.number().int().min(0).max(100_000).default(0),
  loanDate: optionalIsoDate,
  dueDate: optionalIsoDate,
  status: z.enum(["open", "settled", "needs_details"]).default("needs_details"),
  notes,
}).strict();

export const createFinanceDebtSchema = financeDebtFields.refine(
  (value) => !value.dueDate || !value.loanDate || value.dueDate >= value.loanDate,
  "Due date cannot be before the loan date."
);

export const updateFinanceDebtSchema = financeDebtFields.partial()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.")
  .refine(
    (value) => !value.dueDate || !value.loanDate || value.dueDate >= value.loanDate,
    "Due date cannot be before the loan date."
  );

export const createFinanceRecurringSchema = z.object({
  name: shortText,
  type: z.enum(FINANCE_TRANSACTION_TYPES),
  accountId: shortText,
  relatedAccountId: shortText.nullable().optional(),
  categoryId: shortText.nullable().optional(),
  amount: positiveMoney,
  cadence: z.enum(FINANCE_RECURRING_CADENCES),
  nextRunDate: isoDate,
  endDate: optionalIsoDate,
  isActive: z.boolean().default(true),
}).strict();

export const updateFinanceRecurringSchema = createFinanceRecurringSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "No changes supplied."
);

export const financeResourceSchema = z.enum([
  "accounts",
  "categories",
  "transactions",
  "budgets",
  "goals",
  "debts",
  "recurring",
]);

export const financeResourceRequestSchema = z.object({
  resource: financeResourceSchema,
  id: shortText.optional(),
  data: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const financeImportRowSchema = z.object({
  row: z.number().int().min(1),
  occurredOn: isoDate.nullable(),
  occurredAt: z.number().int().nullable(),
  datePrecision: z.enum(FINANCE_DATE_PRECISIONS),
  type: z.enum(FINANCE_TRANSACTION_TYPES),
  amount: positiveMoney,
  category: shortText.nullable(),
  account: shortText,
  description: shortText,
  merchant: shortText.nullable(),
  sourceSheet: shortText.nullable(),
  issues: z.array(z.object({
    row: z.number().int(),
    field: shortText,
    level: z.enum(["error", "warning", "info"]),
    message: z.string().trim().min(1).max(300),
  })).default([]),
}).strict();

export const financeImportCommitSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  fileHash: z.string().trim().regex(/^[a-f0-9]{64}$/, "File hash must be a SHA-256 hex digest.").optional(),
  confirmExactDuplicate: z.boolean().optional(),
  rows: z.array(financeImportRowSchema).min(1).max(5000),
}).strict();

export interface SuspectedDuplicate {
  row: number;
  type: string;
  amount: number;
  occurredOn: string | null;
  description: string;
  existingDescription: string;
}

export type CreateFinanceAccountInput = z.infer<typeof createFinanceAccountSchema>;
export type CreateFinanceCategoryInput = z.infer<typeof createFinanceCategorySchema>;
export type CreateFinanceTransactionInput = z.infer<typeof createFinanceTransactionSchema>;
export type CreateFinanceBudgetInput = z.infer<typeof createFinanceBudgetSchema>;
export type CreateFinanceGoalInput = z.infer<typeof createFinanceGoalSchema>;
export type CreateFinanceDebtInput = z.infer<typeof createFinanceDebtSchema>;
export type CreateFinanceRecurringInput = z.infer<typeof createFinanceRecurringSchema>;
export type FinanceImportCommitInput = z.infer<typeof financeImportCommitSchema>;

export const updateFinancePreferencesSchema = z.object({
  currency: z.string().trim().min(3).max(8).optional(),
  startingBalance: z.number().int().min(-999999999999).max(999999999999).optional(),
  currentBalanceAnchor: z.number().int().min(-999999999999).max(999999999999).optional(),
  budgetAnchorDay: z.number().int().min(1).max(31).nullable().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "No changes supplied.");

export type UpdateFinancePreferencesInput = z.infer<typeof updateFinancePreferencesSchema>;

export const createFinancePaymentMethodSchema = z.object({
  name: shortText,
  type: z.enum(["cash","bank","card","mobile_money","other"]).default("other"),
  details: z.string().trim().max(200).nullable().optional(),
  isDefault: z.boolean().optional(),
}).strict();

export const updateFinancePaymentMethodSchema = createFinancePaymentMethodSchema.partial().refine(
  (v) => Object.keys(v).length > 0, "No changes supplied."
);

export const createFinanceSubscriptionSchema = z.object({
  name: shortText,
  amount: positiveMoney,
  currency: z.string().trim().min(3).max(8).default("UGX"),
  cadence: z.enum(FINANCE_RECURRING_CADENCES).default("monthly"),
  nextDueDate: isoDate,
  endDate: optionalIsoDate,
  accountId: shortText.nullable().optional(),
  paymentMethodId: shortText.nullable().optional(),
  categoryId: shortText.nullable().optional(),
  notes,
  isActive: z.boolean().default(true),
}).strict();

export const updateFinanceSubscriptionSchema = createFinanceSubscriptionSchema.partial().refine(
  (v) => Object.keys(v).length > 0, "No changes supplied."
);

export type CreateFinancePaymentMethodInput = z.infer<typeof createFinancePaymentMethodSchema>;
export type UpdateFinancePaymentMethodInput = z.infer<typeof updateFinancePaymentMethodSchema>;
export type CreateFinanceSubscriptionInput = z.infer<typeof createFinanceSubscriptionSchema>;
export type UpdateFinanceSubscriptionInput = z.infer<typeof updateFinanceSubscriptionSchema>;
export type FinanceResourceRequest = z.infer<typeof financeResourceRequestSchema>;

/** The import schema checks shape; this also checks preview errors and date consistency. */
export function isFinanceImportRowReady(row: FinanceImportCommitInput["rows"][number]): boolean {
  if (row.issues.some((issue) => issue.level === "error")) return false;
  switch (row.datePrecision) {
    case "unknown": return row.occurredOn === null && row.occurredAt === null;
    case "day": return row.occurredOn !== null && row.occurredAt === null;
    case "minute": return row.occurredAt !== null && Number.isFinite(new Date(row.occurredAt).getTime());
  }
}
