import { describe, expect, it } from "vitest";
import { getConquestStreak, getDailyConquestAreas, getDailyConquestScore, resolvePillarForCategory } from "./conquest";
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
    expect(getDailyConquestAreas(score).map(({ id, habitsDone, habitsTotal }) => [id, habitsDone, habitsTotal])).toEqual([
      ["physical", 1, 1],
      ["mental", 0, 1],
      ["financial", 0, 1],
      ["spiritual", 0, 1],
    ]);
  });

  it("includes routine and other habits in the pillar totals (QA D2)", () => {
    expect(resolvePillarForCategory("routine")).toBe("physical");
    expect(resolvePillarForCategory("other")).toBe("spiritual");

    const habits = [
      habit({ id: "h-routine", name: "Make the bed", category: "routine" }),
      habit({ id: "h-other", name: "Water the plants", category: "other" }),
      habit({ id: "h-health", name: "Walk", category: "health" }),
    ];
    const schedules = habits.map((h) => schedule({ id: `s-${h.id}`, habitId: h.id }));
    const logs = [
      log({ habitId: "h-routine", date: "2026-03-10", status: 1 }),
      log({ habitId: "h-other", date: "2026-03-10", status: 0 }),
      // health habit not logged yet
    ];
    const score = getDailyConquestScore({ habits, logs, schedules, exceptions: [], date: "2026-03-10" });
    expect(getDailyConquestAreas(score).map(({ id, habitsDone, habitsTotal }) => [id, habitsDone, habitsTotal])).toEqual([
      ["physical", 1, 2],
      ["mental", 0, 0],
      ["financial", 0, 0],
      ["spiritual", 0, 1],
    ]);
    // Area scheduled-opportunity totals agree with the scheduled habit count.
    const scheduledByPillar = score.pillars.reduce((sum, p) => sum + p.summary.scheduled, 0);
    expect(scheduledByPillar).toBe(3);
  });

  it("counts each scheduled habit once and requires all its scheduled occurrences", () => {
    const date = "2026-03-10";
    const habits = [
      habit({ id: "water", name: "Drink water", category: "health" }),
      habit({ id: "walk", name: "Walk", category: "health" }),
      habit({ id: "read", name: "Read", category: "learning" }),
      habit({ id: "study", name: "Study", category: "learning" }),
      habit({ id: "journal", name: "Journal", category: "mindset", isActive: false }),
    ];
    const schedules = [
      schedule({ id: "old-water", habitId: "water", effectiveTo: "2026-03-09" }),
      schedule({ id: "new-water", habitId: "water", version: 2, effectiveFrom: date, timesPerDay: 2 }),
      schedule({ id: "daily-walk", habitId: "walk" }),
      schedule({ id: "daily-read", habitId: "read" }),
      schedule({ id: "weekly-study", habitId: "study", cadence: "weekly", weekdays: [1] }),
      schedule({ id: "daily-journal", habitId: "journal" }),
    ];
    const logs = [
      log({ habitId: "water", date, status: 1, occurrence: undefined }),
      log({ habitId: "water", date, occurrence: 2, status: 0.5 }),
      log({ habitId: "water", date, occurrence: 3, status: 1 }),
      log({ habitId: "water", date: "2026-03-09", occurrence: 2, status: 1 }),
      log({ habitId: "walk", date, status: 1 }),
      log({ habitId: "read", date, status: 1 }),
      log({ habitId: "study", date, status: 1 }),
      log({ habitId: "journal", date, status: 1 }),
    ];
    const args = {
      habits, schedules, logs, date,
      exceptions: [{
        id: "read-skip", habitId: "read", startDate: date, endDate: date,
        kind: "skip" as const, reason: null, createdAt: `${date}T00:00:00Z`,
      }],
    };
    const areas = getDailyConquestAreas(getDailyConquestScore(args));
    expect(areas.map(({ habitsDone, habitsTotal }) => [habitsDone, habitsTotal])).toEqual([
      [1, 2], [0, 0], [0, 0], [0, 0],
    ]);

    const updated = getDailyConquestAreas(getDailyConquestScore({
      ...args,
      logs: [...logs, log({ habitId: "water", date, occurrence: 2, status: 1 })],
    }));
    expect(updated[0]).toMatchObject({ habitsDone: 2, habitsTotal: 2 });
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
