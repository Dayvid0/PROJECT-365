import { describe, expect, it } from "vitest";
import { planScheduleCarryover, planScheduleRetractions } from "../schedule-carryover";
import { scheduledOpportunitiesForRange } from "../schedule";
import type { Habit, HabitSchedule } from "../types";

function habit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: "habit-a",
    name: "Read",
    description: null,
    category: "learning",
    order: 0,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    color: "#8bc34a",
    kind: "check_in",
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
    ...overrides,
  };
}

function schedule(overrides: Partial<HabitSchedule> = {}): HabitSchedule {
  return {
    id: "version-1",
    habitId: "habit-a",
    version: 1,
    effectiveFrom: "2026-01-01",
    effectiveTo: "2026-11-30",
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

const TODAY = "2026-12-01";

describe("planScheduleCarryover", () => {
  it("appends a seed starting today for an active habit scheduled last month", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [schedule()],
      today: TODAY,
    });

    expect(seeds).toEqual([
      {
        habitId: "habit-a",
        effectiveFrom: TODAY,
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
      },
    ]);
  });

  it("starts January's continuation on the first visit without backfilling the gap", () => {
    const december = schedule({ effectiveTo: "2026-12-15" });
    const seeds = planScheduleCarryover({
      habits: [habit(), habit({ id: "ended-in-november" })],
      schedules: [december, schedule({ habitId: "ended-in-november" })],
      today: "2027-01-04",
    });
    // Only the December-ended habit resumes in January: the November-ended
    // one was left behind and must not be revived (owner, 2026-12-14).
    expect(seeds.map(({ habitId }) => habitId)).toEqual(["habit-a"]);
    const continuation = { ...december, ...seeds[0], id: "version-2", version: 2, effectiveTo: null };

    expect(scheduledOpportunitiesForRange([december, continuation], [], "2026-12-15", "2027-01-05")
      .map(({ date }) => date)).toEqual(["2026-12-15", "2027-01-04", "2027-01-05"]);
  });

  it("copies every cadence and target field from the latest version", () => {
    const latest = schedule({
      id: "version-2",
      version: 2,
      effectiveFrom: "2026-06-01",
      effectiveTo: "2026-11-30",
      cadence: "daily",
      timesPerDay: 3,
      targetValue: 12,
      unit: "pages",
      targetDurationSeconds: 90,
      dayStartMinute: 240,
      timezone: "America/New_York",
    });
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [schedule({ id: "version-1", version: 1, effectiveTo: "2026-05-31" }), latest],
      today: TODAY,
    });

    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toMatchObject({
      habitId: "habit-a",
      effectiveFrom: TODAY,
      cadence: "daily",
      timesPerDay: 3,
      targetValue: 12,
      unit: "pages",
      targetDurationSeconds: 90,
      dayStartMinute: 240,
      timezone: "America/New_York",
    });
  });

  it("continues the existing phase for weekly and interval schedules and keeps monthly dates", () => {
    const seeds = planScheduleCarryover({
      habits: [
        habit({ id: "weekly", name: "Weekly" }),
        habit({ id: "interval", name: "Interval" }),
        habit({ id: "monthly", name: "Monthly" }),
        habit({ id: "other-weekly", name: "Other weekly" }),
      ],
      schedules: [
        schedule({
          habitId: "weekly",
          cadence: "weekly",
          weekdays: [1, 3, 5],
          anchorDate: "2026-01-05",
        }),
        schedule({
          habitId: "interval",
          cadence: "interval",
          intervalDays: 3,
          anchorDate: "2026-01-01",
        }),
        schedule({
          habitId: "monthly",
          cadence: "monthly",
          monthDay: 31,
          anchorDate: "2026-01-01",
        }),
        schedule({
          habitId: "other-weekly",
          cadence: "weekly",
          timesPerWeek: 4,
          weekdays: [],
          anchorDate: "2026-01-01",
        }),
      ],
      today: TODAY,
    });

    expect(seeds.find((seed) => seed.habitId === "weekly")).toMatchObject({
      effectiveFrom: TODAY,
      cadence: "weekly",
      weekdays: [1, 3, 5],
      anchorDate: "2026-01-05",
    });
    expect(seeds.find((seed) => seed.habitId === "interval")).toMatchObject({
      effectiveFrom: TODAY,
      cadence: "interval",
      intervalDays: 3,
      anchorDate: "2026-01-01",
    });
    expect(seeds.find((seed) => seed.habitId === "monthly")).toMatchObject({
      effectiveFrom: TODAY,
      cadence: "monthly",
      monthDay: 31,
      anchorDate: "2026-01-01",
    });
    expect(seeds.find((seed) => seed.habitId === "other-weekly")).toMatchObject({
      cadence: "weekly",
      timesPerWeek: 4,
      anchorDate: "2026-01-01",
    });

    const interval = schedule({ cadence: "interval", intervalDays: 3, anchorDate: "2026-01-01" });
    const seed = planScheduleCarryover({ habits: [habit()], schedules: [interval], today: TODAY })[0]!;
    const continuation = { ...interval, ...seed, id: "version-2", version: 2, effectiveTo: null };
    expect(scheduledOpportunitiesForRange([interval, continuation], [], "2026-11-29", "2026-12-08")
      .map(({ date }) => date)).toEqual(["2026-11-30", "2026-12-03", "2026-12-06"]);
  });

  it("does not carry archived habits, but defaults a never-scheduled active habit to daily", () => {
    const seeds = planScheduleCarryover({
      habits: [habit({ id: "archived", isActive: false }), habit({ id: "no-schedule" })],
      schedules: [schedule({ habitId: "archived" })],
      today: TODAY,
      timezone: "Africa/Kampala",
    });

    expect(seeds).toEqual([
      {
        habitId: "no-schedule",
        effectiveFrom: TODAY,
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
        timezone: "Africa/Kampala",
        anchorDate: TODAY,
      },
    ]);
  });

  it("copies a never-scheduled habit's own target fields into its daily seed", () => {
    const seeds = planScheduleCarryover({
      habits: [habit({ kind: "count", targetValue: 12, unit: "pages", targetDurationSeconds: 90 })],
      schedules: [],
      today: TODAY,
      timezone: "Africa/Kampala",
    });

    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toMatchObject({
      habitId: "habit-a",
      effectiveFrom: TODAY,
      cadence: "daily",
      timesPerDay: 1,
      targetValue: 12,
      unit: "pages",
      targetDurationSeconds: 90,
      timezone: "Africa/Kampala",
      anchorDate: TODAY,
    });
  });

  it("does not duplicate an open-ended version", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [
        schedule({ id: "v1", version: 1, effectiveTo: "2026-11-30" }),
        schedule({
          id: "v2",
          version: 2,
          effectiveFrom: TODAY,
          effectiveTo: null,
        }),
      ],
      today: TODAY,
    });

    expect(seeds).toEqual([]);
  });

  it("does not bridge over an already scheduled later version", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [
        schedule({ id: "v2", version: 2, effectiveTo: "2026-11-30" }),
        schedule({
          id: "v1",
          version: 1,
          effectiveFrom: "2026-12-10",
          effectiveTo: "2026-12-20",
        }),
      ],
      today: TODAY,
    });

    expect(seeds).toEqual([]);
  });

  it("does not carry a version that still applies today", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [schedule({ effectiveTo: TODAY })],
      today: TODAY,
    });

    expect(seeds).toEqual([]);
  });

  it("uses the highest version as the latest and leaves historical versions untouched", () => {
    const habits = [habit(), habit({ id: "habit-b", name: "Write" })];
    const schedules = [
      schedule({ id: "v1", version: 1, effectiveTo: "2026-05-31", anchorDate: "2026-01-01" }),
      schedule({
        id: "v2",
        version: 2,
        effectiveFrom: "2026-06-01",
        effectiveTo: "2026-11-30",
        anchorDate: "2026-06-01",
      }),
      schedule({ habitId: "habit-b", id: "b1", effectiveTo: "2026-11-29" }),
    ];
    const habitsBefore = structuredClone(habits);
    const schedulesBefore = structuredClone(schedules);

    const seeds = planScheduleCarryover({ habits, schedules, today: TODAY });

    expect(seeds.map((seed) => seed.habitId)).toEqual(["habit-a", "habit-b"]);
    expect(seeds[0]?.anchorDate).toBe("2026-06-01");
    expect(habits).toEqual(habitsBefore);
    expect(schedules).toEqual(schedulesBefore);
  });

  it("does not schedule a never-scheduled habit with no recent activity", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [],
      today: TODAY,
      lastLogByHabitId: new Map(),
    });

    expect(seeds).toEqual([]);
  });

  it("schedules a never-scheduled habit with a recent log", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [],
      today: TODAY,
      lastLogByHabitId: new Map([["habit-a", "2026-11-20"]]),
    });

    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toMatchObject({ habitId: "habit-a", cadence: "daily", effectiveFrom: TODAY });
  });

  it("does not resume last month's schedule for a habit with no recent activity", () => {
    const seeds = planScheduleCarryover({
      habits: [habit()],
      schedules: [schedule()],
      today: TODAY,
      lastLogByHabitId: new Map(),
    });

    expect(seeds).toEqual([]);
  });

  it("retracts a heal-resumed version on a habit abandoned before it started", () => {
    const healed = schedule({ id: "version-2", version: 2, effectiveFrom: "2026-12-14", effectiveTo: null });
    const retractions = planScheduleRetractions({
      habits: [habit()],
      schedules: [schedule({ effectiveTo: "2026-10-31" }), healed],
      lastLogByHabitId: new Map([["habit-a", "2026-10-01"]]),
      today: "2026-12-14",
    });

    expect(retractions).toEqual([
      { scheduleId: "version-2", habitId: "habit-a", effectiveTo: "2026-12-13" },
    ]);
  });

  it("retracts a heal-resumed version when the habit had late-October logs but stayed silent after Oct 28", () => {
    const healed = schedule({ id: "version-2", version: 2, effectiveFrom: "2026-12-14", effectiveTo: null });
    const retractions = planScheduleRetractions({
      habits: [habit()],
      schedules: [schedule({ effectiveTo: "2026-10-28" }), healed],
      lastLogByHabitId: new Map([["habit-a", "2026-10-27"]]),
      today: "2026-12-14",
    });

    expect(retractions).toEqual([
      { scheduleId: "version-2", habitId: "habit-a", effectiveTo: "2026-12-13" },
    ]);
  });

  it("keeps a resumed version when the habit was logged near its start", () => {
    const healed = schedule({ id: "version-2", version: 2, effectiveFrom: "2026-12-14", effectiveTo: null });
    const retractions = planScheduleRetractions({
      habits: [habit()],
      schedules: [schedule({ effectiveTo: "2026-10-31" }), healed],
      lastLogByHabitId: new Map([["habit-a", "2026-12-10"]]),
      today: "2026-12-14",
    });

    expect(retractions).toEqual([]);
  });

  it("never retracts a young habit's first schedule or an ordinary superseding version", () => {
    const young = planScheduleRetractions({
      habits: [habit({ createdAt: "2026-12-13T00:00:00.000Z" })],
      schedules: [schedule({ effectiveFrom: "2026-12-14", effectiveTo: null })],
      lastLogByHabitId: new Map(),
      today: "2026-12-14",
    });
    const superseding = planScheduleRetractions({
      habits: [habit()],
      schedules: [
        schedule({ effectiveTo: "2026-12-13" }),
        schedule({ id: "version-2", version: 2, effectiveFrom: "2026-12-14", effectiveTo: null }),
      ],
      lastLogByHabitId: new Map(),
      today: "2026-12-14",
    });

    expect(young).toEqual([]);
    expect(superseding).toEqual([]);
  });
});
