import { describe, expect, it } from "vitest";
import { advanceRecurringDate, monthlyEquivalent, recurringDatesInRange } from "./recurring";

describe("recurring finance helpers", () => {
  it("advances dates accurately for all cadences", () => {
    expect(advanceRecurringDate("2026-12-15", "weekly")).toBe("2026-12-22");
    expect(advanceRecurringDate("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(advanceRecurringDate("2026-12-15", "quarterly")).toBe("2027-03-15");
    expect(advanceRecurringDate("2026-12-15", "yearly")).toBe("2027-12-15");
  });

  it("normalizes amounts to monthly equivalents", () => {
    expect(monthlyEquivalent(100, "monthly")).toBe(100);
    expect(monthlyEquivalent(1200, "yearly")).toBe(100);
    expect(monthlyEquivalent(300, "quarterly")).toBe(100);
    expect(monthlyEquivalent(100, "weekly")).toBe(433);
  });

  it("projects weekly occurrences within a month and respects endDate", () => {
    expect(recurringDatesInRange("2026-12-01", "weekly", "2026-12-01", "2026-12-31", "2026-12-16")).toEqual([
      "2026-12-01",
      "2026-12-08",
      "2026-12-15",
    ]);
  });
});
