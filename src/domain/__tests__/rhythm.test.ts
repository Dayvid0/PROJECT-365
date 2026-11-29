import { describe, expect, it } from "vitest";
import { buildRhythmWheel } from "../rhythm";
import type { Habit, HabitLog, HabitSchedule, ScheduleException } from "../types";

function habit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: "a",
    name: "Read",
    description: null,
    category: "learning",
    order: 0,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    color: "#3B82F6",
    kind: "check_in",
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
    ...overrides,
  };
}

function schedule(overrides: Partial<HabitSchedule> = {}): HabitSchedule {
  return {
    id: "schedule-a",
    habitId: "a",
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

function exception(overrides: Partial<ScheduleException> = {}): ScheduleException {
  return {
    id: "exception-a",
    habitId: "a",
    startDate: "2026-01-03",
    endDate: "2026-01-03",
    kind: "skip",
    reason: "Outside my control",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function log(overrides: Partial<HabitLog>): HabitLog {
  return {
    habitId: "a",
    date: "2026-01-01",
    status: 1,
    updatedAt: "2026-01-01T12:00:00.000Z",
    occurrence: 1,
    ...overrides,
  };
}

describe("monthly rhythm wheel", () => {
  it("keeps excused days visible without scoring them as partial", () => {
    const wheel = buildRhythmWheel({
      month: "2026-01",
      habits: [habit()],
      schedules: [schedule()],
      exceptions: [exception()],
      logs: [
        log({ date: "2026-01-01", status: 1 }),
        log({ date: "2026-01-02", status: 0.5 }),
      ],
    });

    expect(wheel.habits[0]?.cells[0]?.status).toBe("complete");
    expect(wheel.habits[0]?.cells[1]?.status).toBe("partial");
    expect(wheel.habits[0]?.cells[2]?.status).toBe("excused");
    // The skipped day is removed from 31 scheduled opportunities: (1 + 0.5) / 30.
    expect(wheel.habits[0]?.rate).toBeCloseTo(0.05);
    expect(wheel.rate).toBeCloseTo(0.05);
  });

  it("shows scheduled-but-unlogged days as open, not missed", () => {
    const wheel = buildRhythmWheel({
      month: "2026-01",
      habits: [habit()],
      schedules: [schedule()],
      exceptions: [],
      logs: [log({ date: "2026-01-01", status: 0 })],
    });

    expect(wheel.habits[0]?.cells[0]?.status).toBe("missed");
    expect(wheel.habits[0]?.cells[1]?.status).toBe("open");
  });

  it("scores each scheduled occurrence, matching the dashboard monthly rate", () => {
    const wheel = buildRhythmWheel({
      month: "2026-01",
      habits: [habit()],
      schedules: [schedule({ timesPerDay: 2 })],
      exceptions: [],
      logs: [
        log({ date: "2026-01-01", occurrence: 1, status: 1 }),
        log({ date: "2026-01-01", occurrence: 2, status: 0 }),
      ],
    });

    expect(wheel.habits[0]?.rate).toBeCloseTo(1 / 62);
    expect(wheel.rate).toBeCloseTo(1 / 62);
  });

  it("only includes habits scheduled or logged in the month", () => {
    const wheel = buildRhythmWheel({
      month: "2026-01",
      habits: [habit(), habit({ id: "quiet", name: "Quiet" }), habit({ id: "old", name: "Old log" })],
      schedules: [schedule()],
      exceptions: [],
      logs: [log({ habitId: "old", date: "2026-01-04", status: 1 })],
    });

    expect(wheel.habits.map((ring) => ring.id)).toEqual(["a", "old"]);
    expect(wheel.habits.find((ring) => ring.id === "old")?.scoredOpportunities).toBe(0);
    // Only habits with scheduled opportunities contribute to the monthly score.
    expect(wheel.rate).toBe(0);
  });
});
