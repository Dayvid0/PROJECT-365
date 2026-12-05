import { describe, expect, it } from "vitest";
import { getDailyConquestScore, getConquestStreak } from "./conquest";
import type { Habit, HabitLog, HabitSchedule } from "./types";

function habit(overrides: Partial<Habit> & Pick<Habit, "id" | "name" | "category">): Habit {
  return {
    description: null,
    order: 0,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    color: "#000",
    kind: "check_in",
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
    ...overrides,
  };
}

function schedule(overrides: Partial<HabitSchedule> & Pick<HabitSchedule, "id" | "habitId">): HabitSchedule {
  return {
    version: 1,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    cadence: "daily",
    weekdays: [],
    timesPerWeek: null,
    intervalDays: null,
    monthDay: null,
    timesPerDay: 1,
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
    dayStartMinute: 0,
    timezone: "UTC",
    anchorDate: "2026-01-01",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function log(overrides: Partial<HabitLog> & Pick<HabitLog, "habitId" | "date" | "status">): HabitLog {
  return {
    updatedAt: "2026-01-01T00:00:00.000Z",
    occurrence: 1,
    value: null,
    unit: null,
    note: null,
    source: "manual",
    startedAt: null,
    endedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    editedAt: null,
    ...overrides,
  };
}

describe("Daily Conquest", () => {
  it("maps default pillars and computes a 2/4 win", () => {
    const habits = [
      habit({ id: "h-phys", name: "Walk", category: "health" }),
      habit({ id: "h-ment", name: "Read", category: "learning" }),
      habit({ id: "h-fin", name: "Deep work", category: "work" }),
      habit({ id: "h-spi", name: "Meditate", category: "mindset" }),
    ];
    const schedules = habits.map((h) => schedule({ id: `s-${h.id}`, habitId: h.id }));
    const logs = [
      log({ habitId: "h-phys", date: "2026-03-10", status: 1 }),
      log({ habitId: "h-ment", date: "2026-03-10", status: 0.5 }),
      // financial/spiritual not logged
    ];

    const score = getDailyConquestScore({ habits, logs, schedules, exceptions: [], date: "2026-03-10" });
    expect(score.won).toBe(2);
    expect(score.total).toBe(4);
    expect(score.isConquered).toBe(false);
    expect(score.pillars.find((p) => p.pillar === "physical")?.hasProgress).toBe(true);
    expect(score.pillars.find((p) => p.pillar === "mental")?.hasProgress).toBe(true);
    expect(score.pillars.find((p) => p.pillar === "financial")?.hasProgress).toBe(false);
  });

  it("counts a day as conquered when all scheduled pillars have progress", () => {
    const habits = [
      habit({ id: "h-phys", name: "Walk", category: "health" }),
      habit({ id: "h-ment", name: "Read", category: "learning" }),
    ]; // only 2 pillars scheduled
    const schedules = habits.map((h) => schedule({ id: `s-${h.id}`, habitId: h.id }));
    const logs = [
      log({ habitId: "h-phys", date: "2026-03-10", status: 1 }),
      log({ habitId: "h-ment", date: "2026-03-10", status: 1 }),
    ];
    const score = getDailyConquestScore({ habits, logs, schedules, exceptions: [], date: "2026-03-10" });
    expect(score.isConquered).toBe(true);
    expect(score.won).toBe(2);
  });

  it("does not count unscheduled days as conquered", () => {
    const habits = [habit({ id: "h-phys", name: "Walk", category: "health" })];
    const schedules = [schedule({ id: "s1", habitId: "h-phys", cadence: "weekly", weekdays: [1] })]; // Monday only
    const score = getDailyConquestScore({ habits, logs: [], schedules, exceptions: [], date: "2026-03-10" }); // Tue
    expect(score.isConquered).toBe(false);
    expect(score.pillars.find((p) => p.pillar === "physical")?.isEmpty).toBe(true);
  });

  it("computes current conquest streak with grace for unlogged today", () => {
    const habits = [
      habit({ id: "h-phys", name: "Walk", category: "health" }),
      habit({ id: "h-ment", name: "Read", category: "learning" }),
    ];
    const schedules = habits.map((h) => schedule({ id: `s-${h.id}`, habitId: h.id }));
    const logs = [
      log({ habitId: "h-phys", date: "2026-03-09", status: 1 }),
      log({ habitId: "h-ment", date: "2026-03-09", status: 1 }),
      log({ habitId: "h-phys", date: "2026-03-08", status: 1 }),
      log({ habitId: "h-ment", date: "2026-03-08", status: 1 }),
      // 2026-03-10 has no logs yet (today)
    ];
    const streak = getConquestStreak({ habits, logs, schedules, exceptions: [], endDate: "2026-03-10" });
    expect(streak.current).toBe(2);
    expect(streak.best).toBeGreaterThanOrEqual(2);
  });
});
