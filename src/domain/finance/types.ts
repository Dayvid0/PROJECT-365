/**
 * Finance domain contract. All money values are integer currency units (UGX by
 * default). Day-level imported records keep `occurredOn` without inventing a
 * clock time; undated records keep both date fields null and stay visible as
 * "Needs date".
 */

export const FINANCE_ACCOUNT_TYPES = [
  "cash",
  "bank",
  "mobile_money",
  "savings",
  "other",
] as const;
export type FinanceAccountType = (typeof FINANCE_ACCOUNT_TYPES)[number];

export const FINANCE_TRANSACTION_TYPES = [
  "income",
  "expense",
  "transfer",
  "loan_received",
  "loan_repayment",
  "interest",
  "savings_allocation",
] as const;
export type FinanceTransactionType = (typeof FINANCE_TRANSACTION_TYPES)[number];

export const FINANCE_CATEGORY_KINDS = ["income", "expense", "savings"] as const;
export type FinanceCategoryKind = (typeof FINANCE_CATEGORY_KINDS)[number];

export const FINANCE_PERIODS = ["weekly", "monthly", "quarterly", "yearly"] as const;
export type FinancePeriod = (typeof FINANCE_PERIODS)[number];

export const FINANCE_DATE_PRECISIONS = ["minute", "day", "unknown"] as const;
export type FinanceDatePrecision = (typeof FINANCE_DATE_PRECISIONS)[number];

export const FINANCE_SOURCES = ["manual", "import", "recurring"] as const;
export type FinanceSource = (typeof FINANCE_SOURCES)[number];

export const FINANCE_RECURRING_CADENCES = [
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
] as const;
export type FinanceRecurringCadence = (typeof FINANCE_RECURRING_CADENCES)[number];

export interface FinanceAccount {
  id: string;
  userId: string;
  name: string;
  type: FinanceAccountType;
  currency: string;
  openingBalance: number;
  currentBalance: number;
  isSample: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceCategory {
  id: string;
  userId: string;
  name: string;
  kind: FinanceCategoryKind;
  position: number;
  isActive: boolean;
}

export interface FinanceTransaction {
  id: string;
  userId: string;
  accountId: string;
  relatedAccountId: string | null;
  type: FinanceTransactionType;
  categoryId: string | null;
  subcategory: string | null;
  amount: number;
  occurredOn: string | null;
  occurredAt: number | null;
  datePrecision: FinanceDatePrecision;
  description: string;
  merchant: string | null;
  notes: string | null;
  tags: string[];
  source: FinanceSource;
  importBatchId: string | null;
  importRowKey: string | null;
  debtId: string | null;
  goalId: string | null;
  recurringRuleId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceBudget {
  id: string;
  userId: string;
  scope: "overall" | "category";
  categoryId: string | null;
  period: "weekly" | "monthly";
  amount: number;
  rollover: boolean;
  startDate: string;
  isActive: boolean;
}

export interface FinanceBudgetStatus {
  budget: FinanceBudget;
  label: string;
  planned: number;
  actual: number;
  remaining: number;
  utilisation: number;
  rolloverCredit: number;
  isOver: boolean;
  isNear: boolean;
}

export interface FinanceSavingsGoal {
  id: string;
  userId: string;
  name: string;
  targetAmount: number;
  openingSaved: number;
  currentSaved: number;
  targetDate: string | null;
  contributionFrequency: FinanceRecurringCadence;
  contributionAmount: number;
  position: number;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceDebt {
  id: string;
  userId: string;
  lender: string;
  originalAmount: number;
  outstandingBalance: number;
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  interestRateBps: number;
  loanDate: string | null;
  dueDate: string | null;
  status: "open" | "settled" | "needs_details";
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceDebtProjection {
  debtId: string;
  monthsRemaining: number | null;
  projectedPayoffDate: string | null;
  monthlyContribution: number;
  totalInterestProjected: number;
}

export interface FinancePreferences {
  userId: string;
  currency: string;
  startingBalance: number;
  currentBalanceAnchor: number;
  budgetAnchorDay: number | null;
  updatedAt: number;
}

/** Whole units of the reporting currency, never converted from other accounts. */
export type FinanceSummary =
  | { state: "no-accounts" }
  | { state: "unavailable" }
  | { state: "no-reporting-accounts"; currency: string; excludedCurrencies: string[] }
  | {
      state: "available";
      currency: string;
      allAccountBalance: number;
      liquidBalance: number;
      upcomingObligations30d: number;
      liquidAfterObligations: number;
      upcomingCount: number;
      excludedCurrencies: string[];
    };

export const FINANCE_PAYMENT_METHOD_TYPES = ["cash", "bank", "card", "mobile_money", "other"] as const;
export type FinancePaymentMethodType = (typeof FINANCE_PAYMENT_METHOD_TYPES)[number];

export interface FinancePaymentMethod {
  id: string;
  userId: string;
  name: string;
  type: FinancePaymentMethodType;
  details: string | null;
  isDefault: boolean;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceSubscription {
  id: string;
  userId: string;
  name: string;
  amount: number;
  currency: string;
  cadence: FinanceRecurringCadence;
  nextDueDate: string;
  endDate: string | null;
  accountId: string | null;
  paymentMethodId: string | null;
  categoryId: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceRecurringRule {
  id: string;
  userId: string;
  name: string;
  type: FinanceTransactionType;
  accountId: string;
  relatedAccountId: string | null;
  categoryId: string | null;
  amount: number;
  cadence: FinanceRecurringCadence;
  nextRunDate: string;
  endDate: string | null;
  isActive: boolean;
  createdAt: number;
}

export interface FinanceImportBatch {
  id: string;
  userId: string;
  fileName: string;
  fileHash: string | null;
  rowCount: number;
  issueCount: number;
  status: "preview" | "imported" | "rejected";
  createdAt: number;
}

export interface FinanceImportIssue {
  row: number;
  field: string;
  level: "error" | "warning" | "info";
  message: string;
}

export interface FinanceImportRow {
  row: number;
  occurredOn: string | null;
  occurredAt: number | null;
  datePrecision: FinanceDatePrecision;
  type: FinanceTransactionType;
  amount: number;
  category: string | null;
  account: string;
  description: string;
  merchant: string | null;
  sourceSheet: string | null;
  issues: FinanceImportIssue[];
}

export interface FinanceImportPreview {
  fileName: string;
  /** SHA-256 hex of the uploaded file bytes (exact re-import detection). */
  fileHash: string;
  rows: FinanceImportRow[];
  issues: FinanceImportIssue[];
  detectedColumns: Record<string, string | null>;
}

export interface FinanceMetric {
  label: string;
  value: number;
  caption: string;
  tone: "neutral" | "primary" | "attention" | "muted";
}

export interface FinanceSeriesPoint {
  label: string;
  income: number;
  expense: number;
  net: number;
  savings: number;
}

export interface FinanceCategorySlice {
  categoryId: string | null;
  label: string;
  value: number;
  colour: string;
}

export interface FinanceInsight {
  id: string;
  title: string;
  detail: string;
  evidenceTransactionIds: string[];
  tone: "neutral" | "attention";
}

export interface FinanceOverview {
  period: FinancePeriod;
  periodStart: string;
  periodEnd: string;
  metrics: FinanceMetric[];
  incomeVsExpense: FinanceSeriesPoint[];
  spendingTrend: FinanceSeriesPoint[];
  categoryBreakdown: FinanceCategorySlice[];
  budgetStatuses: FinanceBudgetStatus[];
  recentTransactions: FinanceTransaction[];
  upcomingRecurring: FinanceRecurringRule[];
  insights: FinanceInsight[];
  undatedCount: number;
}

export interface FinanceReportData {
  period: FinancePeriod;
  incomeVsExpense: FinanceSeriesPoint[];
  spendingByCategory: FinanceCategorySlice[];
  dailyTrend: FinanceSeriesPoint[];
  monthlyComparison: FinanceSeriesPoint[];
  savingsRate: number | null;
  budgetPerformance: FinanceBudgetStatus[];
  debtReduction: Array<{ label: string; balance: number }>;
  netWorthHistory: Array<{ label: string; value: number }>;
  cashFlow: FinanceSeriesPoint[];
  insights: FinanceInsight[];
}

/** One account balance or one loan's outstanding principal on a month page. */
export interface FinanceMonthBalance {
  id: string;
  name: string;
  value: number;
}

/**
 * A fresh month page. Carried-forward values are derived from real records
 * dated before the first of the month; nothing is invented or reset. Undated
 * records belong to no month and are reported separately rather than folded in.
 *
 * Liquid cash covers `cash`, `bank`, and `mobile_money` accounts. Savings is
 * its own bucket. `other` accounts count toward total assets and net worth but
 * are neither liquid cash nor savings. Declared balances come straight from
 * the user-entered `account.openingBalance` values; they are never derived
 * from the replay and may legitimately differ from carried-forward values.
 */
export interface FinanceMonthPage {
  month: string;
  label: string;
  openingCashOnHand: number;
  openingLiquidCash: number;
  openingSavings: number;
  closingCashOnHand: number;
  closingLiquidCash: number;
  closingSavings: number;
  declaredOpeningLiquidCash: number;
  declaredOpeningSavings: number;
  openingAssets: number;
  closingAssets: number;
  openingNetWorth: number;
  closingNetWorth: number;
  /** Compatibility aliases: cash here means liquid cash only. */
  openingCash: number;
  closingCash: number;
  openingDebt: number;
  closingDebt: number;
  openingAccounts: FinanceMonthBalance[];
  openingDebts: FinanceMonthBalance[];
  hasSampleAccounts: boolean;
  transactions: FinanceTransaction[];
  undatedCount: number;
}

export interface FinanceBootstrap {
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  transactions: FinanceTransaction[];
  budgets: FinanceBudget[];
  goals: FinanceSavingsGoal[];
  debts: FinanceDebt[];
  recurring: FinanceRecurringRule[];
  importBatches: FinanceImportBatch[];
  overview: FinanceOverview;
  reports: FinanceReportData;
  monthPage: FinanceMonthPage;
}
