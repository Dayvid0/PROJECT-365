import { describe, expect, it } from "vitest";
import {
  buildGrowthSeries,
  consistencyRate,
  currentStreakFromStatuses,
  deltaPercent,
  ownerUserStatus,
} from "../owner-console";
import type { HabitStatus } from "../types";

describe("currentStreakFromStatuses", () => {
  const daily = ["2026-12-29", "2026-12-30", "2026-12-31"];
  const statuses = (entries: Array<[string, HabitStatus]>) => new Map<string, HabitStatus>(entries);

  it("counts consecutive completed days ending today", () => {
    expect(
      currentStreakFromStatuses({
        statusByDate: statuses([
          ["2026-12-29", 1],
          ["2026-12-30", 1],
          ["2026-12-31", 1],
        ]),
        scheduledDates: daily,
        todayKey: "2026-12-31",
      })
    ).toBe(3);
  });

  it("gives today one grace pass when unlogged", () => {
    expect(
      currentStreakFromStatuses({
        statusByDate: statuses([
          ["2026-12-29", 1],
          ["2026-12-30", 1],
        ]),
        scheduledDates: daily,
        todayKey: "2026-12-31",
      })
    ).toBe(2);
  });

  it("breaks at an explicitly missed today", () => {
    expect(
      currentStreakFromStatuses({
        statusByDate: statuses([
          ["2026-12-29", 1],
          ["2026-12-30", 1],
          ["2026-12-31", 0],
        ]),
        scheduledDates: daily,
        todayKey: "2026-12-31",
      })
    ).toBe(0);
  });

  it("breaks when a past day is missing", () => {
    expect(
      currentStreakFromStatuses({
        statusByDate: statuses([["2026-12-31", 1]]),
        scheduledDates: daily,
        todayKey: "2026-12-31",
      })
    ).toBe(1);
  });

  it("ignores future scheduled dates and dedupes repeated dates", () => {
    expect(
      currentStreakFromStatuses({
        statusByDate: statuses([
          ["2026-12-30", 1],
          ["2026-12-31", 1],
          ["2027-01-01", 1],
        ]),
        scheduledDates: [...daily, "2026-12-31", "2027-01-01"],
        todayKey: "2026-12-31",
      })
    ).toBe(2);
  });

  it("breaks on a partial day", () => {
    expect(
      currentStreakFromStatuses({
        statusByDate: statuses([
          ["2026-12-29", 1],
          ["2026-12-30", 0.5],
          ["2026-12-31", 1],
        ]),
        scheduledDates: daily,
        todayKey: "2026-12-31",
      })
    ).toBe(1);
  });
});

describe("consistencyRate", () => {
  it("computes completed ÷ planned and null for zero planned", () => {
    expect(consistencyRate(4, 4)).toBe(1);
    expect(consistencyRate(0, 4)).toBe(0);
    expect(consistencyRate(1, 4)).toBe(0.25);
    expect(consistencyRate(0, 0)).toBeNull();
  });
});

describe("ownerUserStatus", () => {
  const todayKey = "2026-12-31";

  it("marks recently created accounts as new", () => {
    expect(
      ownerUserStatus({ createdOn: "2026-12-28", lastActiveOn: null, todayKey })
    ).toBe("new");
  });

  it("marks accounts active in the last 30 days as active", () => {
    expect(
      ownerUserStatus({ createdOn: "2026-11-01", lastActiveOn: "2026-12-30", todayKey })
    ).toBe("active");
  });

  it("marks older inactive accounts as inactive", () => {
    expect(
      ownerUserStatus({ createdOn: "2026-11-01", lastActiveOn: "2026-11-21", todayKey })
    ).toBe("inactive");
    expect(
      ownerUserStatus({ createdOn: "2026-11-01", lastActiveOn: null, todayKey })
    ).toBe("inactive");
  });
});

describe("buildGrowthSeries", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const createdAt = [
    "2026-09-10T00:00:00Z",
    "2026-10-05T00:00:00Z",
    "2026-10-20T00:00:00Z",
    "2026-12-01T00:00:00Z",
  ];

  it("builds trailing months with added and cumulative totals", () => {
    expect(buildGrowthSeries(createdAt, now, 3)).toEqual([
      { month: "2026-10", label: "Oct", added: 2, total: 3 },
      { month: "2026-11", label: "Nov", added: 0, total: 3 },
      { month: "2026-12", label: "Dec", added: 1, total: 4 },
    ]);
  });

  it("returns only the current month when months is 1", () => {
    expect(buildGrowthSeries(createdAt, now, 1)).toEqual([
      { month: "2026-12", label: "Dec", added: 1, total: 4 },
    ]);
  });
});

describe("deltaPercent", () => {
  it("computes relative change with null baseline", () => {
    expect(deltaPercent(15, 10)).toBe(0.5);
    expect(deltaPercent(5, 0)).toBeNull();
    expect(deltaPercent(10, 10)).toBe(0);
  });
});
