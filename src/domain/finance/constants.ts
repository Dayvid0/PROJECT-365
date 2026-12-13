import type {
  FinanceAccount,
  FinanceAccountType,
  FinancePeriod,
  FinanceTransactionType,
} from "./types";

export const FINANCE_DEFAULT_CURRENCY = "UGX";

export const FINANCE_TRANSACTION_LABELS: Record<FinanceTransactionType, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  loan_received: "Loan received",
  loan_repayment: "Principal repayment",
  interest: "Interest",
  savings_allocation: "Savings allocation",
};

export const FINANCE_ACCOUNT_LABELS: Record<FinanceAccountType, string> = {
  cash: "Cash",
  bank: "Bank account",
  mobile_money: "Mobile money",
  savings: "Savings account",
  other: "Other account",
};

/** Liquid money is cash, bank, or mobile money; savings and other holdings are separate. */
export function isLiquidFinanceAccount(account: Pick<FinanceAccount, "type">): boolean {
  return account.type === "cash" || account.type === "bank" || account.type === "mobile_money";
}

export const FINANCE_PERIOD_LABELS: Record<FinancePeriod, string> = {
  weekly: "This week",
  monthly: "This month",
  quarterly: "This quarter",
  yearly: "This year",
};

/** Muted ETHOS tones, not a green/red scoreboard. */
export const FINANCE_CHART_COLOURS = [
  "#8f6b14",
  "#c9a227",
  "#d33d34",
  "#8b8880",
  "#6e6a5f",
  "#b85c1e",
  "#4a4a4c",
  "#a08c4a",
] as const;

export const FINANCE_CATEGORY_LABELS: Record<string, string> = {
  transport: "Transport",
  food: "Food",
  health: "Health",
  misc: "Miscellaneous",
  airtime_data: "Airtime & data",
  entertainment: "Entertainment",
  personal_care: "Personal care",
  interest: "Interest",
  earned_income: "Earned income",
  loans_received: "Loans received",
  savings: "Savings",
};

export function financeCategoryLabel(key: string | null): string {
  if (!key) return "Uncategorised";
  // Seeded categories carry `seed-category-<key>` ids; label from the bare key.
  const bare = key.startsWith("seed-category-") ? key.slice("seed-category-".length) : key;
  return FINANCE_CATEGORY_LABELS[bare] ?? bare.replaceAll("_", " ");
}
