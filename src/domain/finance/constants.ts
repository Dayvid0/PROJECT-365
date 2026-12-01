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

/** Muted Daymark tones, not a green/red scoreboard. */
export const FINANCE_CHART_COLOURS = [
  "#62784c",
  "#8ea173",
  "#d58a65",
  "#8f9c94",
  "#b7c7a1",
  "#c4a38c",
  "#73877e",
  "#a9b58e",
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
  return FINANCE_CATEGORY_LABELS[key] ?? key.replaceAll("_", " ");
}
