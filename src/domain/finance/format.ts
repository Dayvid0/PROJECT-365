import { FINANCE_DEFAULT_CURRENCY } from "./constants";

export function formatFinanceMoney(value: number, currency = FINANCE_DEFAULT_CURRENCY): string {
  try {
    return new Intl.NumberFormat("en-UG", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${Math.round(value).toLocaleString()} ${currency}`;
  }
}

export function formatFinanceDate(value: string | null, timestamp?: number | null): string {
  if (timestamp) {
    return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }
  if (!value) return "Needs date";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "Needs date";
  return date.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
}

export function financeProgress(current: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(1, current / target));
}
