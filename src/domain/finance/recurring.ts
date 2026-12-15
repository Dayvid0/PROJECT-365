/**
 * Recurring finance helpers: advance a YYYY-MM-DD date by cadence, normalize
 * amounts to monthly equivalents, and project occurrences within a month.
 */
import { addDays, addMonths, addYears, format } from "date-fns";
import type { FinanceRecurringCadence } from "./types";

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, (m! || 1) - 1, d! || 1, 12, 0, 0));
}

function formatIsoDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function advanceRecurringDate(dateIso: string, cadence: FinanceRecurringCadence): string {
  const base = parseIsoDate(dateIso);
  switch (cadence) {
    case "weekly":
      return formatIsoDate(addDays(base, 7));
    case "monthly":
      return formatIsoDate(addMonths(base, 1));
    case "quarterly":
      return formatIsoDate(addMonths(base, 3));
    case "yearly":
      return formatIsoDate(addYears(base, 1));
  }
}

export function monthlyEquivalent(amount: number, cadence: FinanceRecurringCadence): number {
  switch (cadence) {
    case "weekly":
      return Math.round((amount * 52) / 12);
    case "monthly":
      return amount;
    case "quarterly":
      return Math.round(amount / 3);
    case "yearly":
      return Math.round(amount / 12);
  }
}

/**
 * Returns all YYYY-MM-DD dates in [rangeStart, rangeEnd] where a recurring item
 * starting on `anchorDate` (with optional `endDate`) falls.
 */
export function recurringDatesInRange(
  anchorDate: string,
  cadence: FinanceRecurringCadence,
  rangeStart: string,
  rangeEnd: string,
  endDate?: string | null
): string[] {
  const effectiveEnd = endDate && endDate < rangeEnd ? endDate : rangeEnd;
  if (anchorDate > effectiveEnd) return [];
  const results: string[] = [];
  let cursor = anchorDate;
  let guard = 0;
  while (cursor <= effectiveEnd && guard < 120) {
    guard += 1;
    if (cursor >= rangeStart) {
      results.push(cursor);
    }
    const next = advanceRecurringDate(cursor, cadence);
    if (next <= cursor) break;
    cursor = next;
  }
  return results;
}
