import { describe, expect, it } from "vitest";
import {
  buildActivationFunnel,
  buildSignupCohorts,
  cohortWeekKey,
  firstCompleteLocalDate,
  firstObservedValidCheckInDate,
  isUtcMondayWeekStart,
  lastCompleteLocalDate,
  lastCompleteLocalDateRange,
  meaningfulActivityDates,
  mergeFollowThrough,
  partialObservedLocalDate,
  summarizeFollowThrough,
  summarizeRewards,
  utcWeekStart,
  validCheckInDates,
  type AccountHabitLog,
  type FollowThroughHabitInput,
  type FunnelAccount,
} from "../account-analytics";
import { daysBetween } from "../schedule";
import type { HabitSchedule, ScheduleException } from "../types";

const schedule = (overrides: Partial<HabitSchedule> = {}): HabitSchedule => ({
  id: "sched-1",
  habitId: "habit-1",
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
});

const exception = (overrides: Partial<ScheduleException> = {}): ScheduleException => ({
  id: "exc-1",
  habitId: "habit-1",
  startDate: "2026-01-02",
  endDate: "2026-01-02",
  kind: "skip",
  reason: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const log = (date: string, overrides: Partial<AccountHabitLog> = {}): AccountHabitLog => ({
  habitId: "habit-1",
  date,
  status: 1,
  source: "manual",
  updatedAt: "2026-01-01T00:00:00.000Z",
  occurrence: 1,
  ...overrides,
});

const valid = (
  logs: AccountHabitLog[],
  options: {
    schedules?: HabitSchedule[];
    exceptions?: ScheduleException[];
    restoredDates?: string[];
  } = {}
) =>
  validCheckInDates({
    habitId: "habit-1",
    logs,
    schedules: options.schedules ?? [schedule()],
    exceptions: options.exceptions ?? [],
    restoredDates: options.restoredDates,
  });

const account = (
  overrides: Partial<FunnelAccount> & Pick<FunnelAccount, "userId" | "createdAt" | "signupWeek">
): FunnelAccount => ({
  timezone: "UTC",
  meaningfulDates: new Set<string>(),
  ...overrides,
});

const habitInput = (
  overrides: Partial<FollowThroughHabitInput> = {}
): FollowThroughHabitInput => ({
  habitId: "habit-1",
  isActive: true,
  schedules: [schedule()],
  exceptions: [],
  logs: [],
  ...overrides,
});

describe("valid check-in eligibility", () => {
  it("accepts a complete eligible manual log and rejects partial, ineligible, skip/break, and restored days", () => {
    expect([...valid([log("2026-01-01")])]).toEqual(["2026-01-01"]);
    expect([...valid([log("2026-01-02", { status: 0.5 })])]).toEqual([]);
    expect([...valid([log("2026-01-03", { source: "import" })])]).toEqual([]);
    expect([...valid([log("2026-01-04", { source: "system" })])]).toEqual([]);
    expect([...valid([log("2026-01-05", { isSkip: true })])]).toEqual([]);
    expect([...valid([log("2026-01-06", { plannedBreak: true })])]).toEqual([]);
    expect([...valid([log("2026-01-07")], { restoredDates: ["2026-01-07"] })]).toEqual([]);
  });

  it("requires every occurrence on a multi-occurrence day to be complete with an eligible source", () => {
    const multi = [schedule({ timesPerDay: 2 })];
    expect([...valid([log("2026-01-07", { occurrence: 1 })], { schedules: multi })]).toEqual([]);
    expect(
      [
        ...valid(
          [
            log("2026-01-07", { occurrence: 1, source: "manual" }),
            log("2026-01-07", { occurrence: 2, source: "import" }),
          ],
          { schedules: multi }
        ),
      ]
    ).toEqual([]);
    expect(
      [
        ...valid(
          [
            log("2026-01-07", { occurrence: 1, source: "manual" }),
            log("2026-01-07", { occurrence: 2, source: "timer" }),
          ],
          { schedules: multi }
        ),
      ]
    ).toEqual(["2026-01-07"]);
  });

  it("does not treat exception/rest days without logs as check-ins, but accepts genuine completions on unscheduled days", () => {
    expect(
      [...valid([], { exceptions: [exception({ startDate: "2026-01-02", endDate: "2026-01-02" })] })]
    ).toEqual([]);
    expect(
      [
        ...valid([log("2026-01-02")], {
          exceptions: [exception({ startDate: "2026-01-02", endDate: "2026-01-02" })],
        }),
      ]
    ).toEqual(["2026-01-02"]);
    // 2026-01-05 is Monday; Tuesday is a rest day on a Monday-only schedule.
    const weekly = [schedule({ cadence: "weekly", weekdays: [1] })];
    expect([...valid([], { schedules: weekly })]).toEqual([]);
    expect([...valid([log("2026-01-06")], { schedules: weekly })]).toEqual(["2026-01-06"]);
  });

  it("keeps historical valid check-ins for archived habits (no isActive gate)", () => {
    const archivedHabitId = "archived-habit";
    const dates = validCheckInDates({
      habitId: archivedHabitId,
      logs: [log("2026-01-01", { habitId: archivedHabitId })],
      schedules: [schedule({ habitId: archivedHabitId })],
      exceptions: [],
    });
    expect([...dates]).toEqual(["2026-01-01"]);
  });
});

describe("meaningful activity", () => {
  it("includes valid check-ins, completed tasks, completed focus sessions, and reading sessions", () => {
    const dates = meaningfulActivityDates({
      validCheckInDates: ["2026-01-01"],
      timezone: "UTC",
      completedTaskAt: ["2026-01-02T10:00:00Z"],
      completedFocusAt: ["2026-01-03T23:30:00Z"],
      readingDates: ["2026-01-04"],
    });
    expect([...dates].sort()).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
      "2026-01-04",
    ]);
  });

  it("maps instants to the account's local day at the timezone boundary", () => {
    const dates = meaningfulActivityDates({
      validCheckInDates: [],
      timezone: "America/Los_Angeles",
      completedTaskAt: ["2026-01-02T01:00:00Z"],
      completedFocusAt: ["2026-01-02T08:00:00Z"],
    });
    expect([...dates].sort()).toEqual(["2026-01-01", "2026-01-02"]);
  });

  it("produces no dates without workspace activity (browser events are not an input)", () => {
    expect([...meaningfulActivityDates({ validCheckInDates: [], timezone: "UTC" })]).toEqual([]);
  });
});

describe("activation funnel", () => {
  const through = "2026-04-01T00:00:00Z";
  const accounts: FunnelAccount[] = [
    account({
      userId: "a1",
      createdAt: "2026-01-01T12:00:00Z",
      signupWeek: "2025-12-29",
      firstHabitAt: "2026-01-01T12:05:00Z",
      firstValidCheckInDate: "2026-01-01",
      meaningfulDates: new Set(["2026-01-01", "2026-01-02"]),
    }),
    account({
      userId: "a2",
      createdAt: "2026-01-01T12:00:00Z",
      signupWeek: "2025-12-29",
      firstHabitAt: null,
      firstValidCheckInDate: "2026-01-01",
      meaningfulDates: new Set(["2026-01-01"]),
    }),
    account({
      userId: "a3",
      createdAt: "2026-01-01T12:00:00Z",
      signupWeek: "2025-12-29",
      firstHabitAt: "2026-01-01T12:05:00Z",
      firstValidCheckInDate: "2026-03-28",
      meaningfulDates: new Set(["2026-03-28", "2026-03-29"]),
    }),
    account({
      userId: "a4",
      createdAt: "2026-02-02T12:00:00Z",
      signupWeek: "2026-02-02",
      firstHabitAt: "2026-02-02T12:05:00Z",
      firstValidCheckInDate: null,
    }),
    account({
      userId: "a5",
      createdAt: through,
      signupWeek: "2026-03-30",
      firstHabitAt: "2026-04-01T00:00:01Z",
    }),
  ];

  it("computes step counts/rates with clear denominators and excludes incomplete return windows", () => {
    const funnel = buildActivationFunnel({ accounts, through });
    expect(funnel).toEqual({
      cohortWeek: null,
      registered: 4,
      firstHabit: { count: 3, rate: 0.75 },
      firstValidCheckIn: { count: 2, rateFromRegistered: 0.5, rateFromFirstHabit: 2 / 3 },
      return7: { eligible: 1, returned: 1, inProgress: 1, rate: 1 },
      return30: { eligible: 1, returned: 1, inProgress: 1, rate: 1 },
    });
  });

  it("requires meaningful activity on a later local day within the inclusive 7/30-day window", () => {
    const base = {
      createdAt: "2026-01-01T12:00:00Z",
      signupWeek: "2025-12-29",
      firstHabitAt: "2026-01-01T12:05:00Z",
      firstValidCheckInDate: "2026-01-01",
    };
    const atBoundary = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "day7",
          meaningfulDates: new Set(["2026-01-01", "2026-01-08"]),
        }),
      ],
      through,
    });
    expect(atBoundary.return7).toEqual({ eligible: 1, returned: 1, inProgress: 0, rate: 1 });
    expect(atBoundary.return30).toEqual({ eligible: 1, returned: 1, inProgress: 0, rate: 1 });

    const justOutside = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "day8",
          meaningfulDates: new Set(["2026-01-01", "2026-01-09"]),
        }),
      ],
      through,
    });
    expect(justOutside.return7).toEqual({ eligible: 1, returned: 0, inProgress: 0, rate: 0 });
    expect(justOutside.return30).toEqual({ eligible: 1, returned: 1, inProgress: 0, rate: 1 });

    const day30 = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "day30",
          meaningfulDates: new Set(["2026-01-01", "2026-01-31"]),
        }),
      ],
      through,
    });
    expect(day30.return30).toEqual({ eligible: 1, returned: 1, inProgress: 0, rate: 1 });
  });

  it("filters to a signup cohort week", () => {
    const funnel = buildActivationFunnel({ accounts, through, cohortWeek: "2026-02-02" });
    expect(funnel).toEqual({
      cohortWeek: "2026-02-02",
      registered: 1,
      firstHabit: { count: 1, rate: 1 },
      firstValidCheckIn: { count: 0, rateFromRegistered: 0, rateFromFirstHabit: 0 },
      return7: { eligible: 0, returned: 0, inProgress: 0, rate: null },
      return30: { eligible: 0, returned: 0, inProgress: 0, rate: null },
    });
  });
});

describe("signup cohorts", () => {
  it("groups by UTC Monday signup week and uses account-local retention windows", () => {
    expect(utcWeekStart("2026-01-05T00:00:00Z")).toBe("2026-01-05");
    expect(utcWeekStart("2026-01-04T23:59:59Z")).toBe("2025-12-29");

    const through = "2026-04-01T00:00:00Z";
    const cohorts = buildSignupCohorts({
      through,
      accounts: [
        account({
          userId: "c1",
          createdAt: "2026-01-05T12:00:00Z",
          signupWeek: utcWeekStart("2026-01-05T12:00:00Z"),
          meaningfulDates: new Set(["2026-01-06", "2026-01-27", "2026-02-03"]),
        }),
        account({
          userId: "c2",
          createdAt: "2026-01-06T01:00:00Z",
          signupWeek: utcWeekStart("2026-01-06T01:00:00Z"),
          meaningfulDates: new Set(["2026-01-05"]),
        }),
        account({
          userId: "c3",
          createdAt: "2026-03-30T12:00:00Z",
          signupWeek: utcWeekStart("2026-03-30T12:00:00Z"),
          meaningfulDates: new Set(["2026-03-31"]),
        }),
        account({
          userId: "c4",
          createdAt: "2026-01-05T02:00:00Z",
          signupWeek: utcWeekStart("2026-01-05T02:00:00Z"),
          timezone: "America/Los_Angeles",
          meaningfulDates: new Set(["2026-01-11"]),
        }),
        account({
          userId: "c5",
          createdAt: "2026-01-05T02:00:00Z",
          signupWeek: utcWeekStart("2026-01-05T02:00:00Z"),
          timezone: "America/Los_Angeles",
          meaningfulDates: new Set(["2026-01-12"]),
        }),
      ],
    });

    expect(cohorts.map((cohort) => cohort.weekStart)).toEqual(["2026-03-30", "2026-01-05"]);
    const mature = cohorts[1]!;
    expect(mature).toEqual({
      weekStart: "2026-01-05",
      size: 4,
      week1: { eligible: 4, retained: 2, inProgress: 0, rate: 0.5 },
      week4: { eligible: 4, retained: 1, inProgress: 0, rate: 0.25 },
      later: { eligible: 4, retained: 1, inProgress: 0, rate: 0.25 },
      status: "complete",
    });

    const incomplete = cohorts[0]!;
    expect(incomplete).toEqual({
      weekStart: "2026-03-30",
      size: 1,
      week1: { eligible: 0, retained: 0, inProgress: 1, rate: null },
      week4: { eligible: 0, retained: 0, inProgress: 1, rate: null },
      later: { eligible: 0, retained: 0, inProgress: 1, rate: null },
      status: "in_progress",
    });
  });
});

describe("habit follow-through", () => {
  it("uses effective-dated schedule versions and computes completed/planned rates", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-18",
      weekStartsOn: 1,
      habits: [
        habitInput({
          schedules: [
            schedule({ id: "v1", version: 1, effectiveFrom: "2026-01-01", effectiveTo: "2026-01-07" }),
            schedule({
              id: "v2",
              version: 2,
              effectiveFrom: "2026-01-08",
              effectiveTo: null,
              cadence: "weekly",
              weekdays: [1],
            }),
          ],
          logs: [
            log("2026-01-01"),
            log("2026-01-02", { source: "timer" }),
            log("2026-01-03", { status: 0.5 }),
            log("2026-01-12"),
          ],
        }),
      ],
    });

    expect(summary.habitsIncluded).toBe(1);
    expect(summary.archivedHabitsExcluded).toBe(0);
    expect(summary.weeks).toEqual([
      { weekStart: "2025-12-29", planned: 4, completed: 2, partial: 1, missed: 1, pending: 0, rate: 0.5 },
      { weekStart: "2026-01-05", planned: 3, completed: 0, partial: 0, missed: 3, pending: 0, rate: 0 },
      { weekStart: "2026-01-12", planned: 1, completed: 1, partial: 0, missed: 0, pending: 0, rate: 1 },
    ]);
    expect(summary.totals).toEqual({
      planned: 8,
      completed: 3,
      partial: 1,
      missed: 4,
      pending: 0,
      rate: 3 / 8,
    });
  });

  it("removes skipped/planned-break opportunities and does not count rest days as missed", () => {
    const withExceptions = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-05",
      weekStartsOn: 1,
      habits: [
        habitInput({
          exceptions: [
            exception({ id: "e1", startDate: "2026-01-02", endDate: "2026-01-02", kind: "skip" }),
            exception({
              id: "e2",
              startDate: "2026-01-04",
              endDate: "2026-01-04",
              kind: "planned_break",
            }),
          ],
        }),
      ],
    });
    expect(withExceptions.totals).toEqual({
      planned: 3,
      completed: 0,
      partial: 0,
      missed: 3,
      pending: 0,
      rate: 0,
    });

    const restDays = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-18",
      weekStartsOn: 1,
      habits: [
        habitInput({ schedules: [schedule({ cadence: "weekly", weekdays: [1] })] }),
      ],
    });
    expect(restDays.totals).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });
    expect(restDays.weeks).toEqual([
      { weekStart: "2026-01-05", planned: 1, completed: 0, partial: 0, missed: 1, pending: 0, rate: 0 },
      { weekStart: "2026-01-12", planned: 1, completed: 0, partial: 0, missed: 1, pending: 0, rate: 0 },
    ]);
  });

  it("groups weeks by the account's weekStartsOn (Monday vs Sunday)", () => {
    const monday = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-04",
      weekStartsOn: 1,
      habits: [habitInput()],
    });
    expect(monday.weeks).toEqual([
      { weekStart: "2025-12-29", planned: 4, completed: 0, partial: 0, missed: 4, pending: 0, rate: 0 },
    ]);

    const sunday = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-04",
      weekStartsOn: 0,
      habits: [habitInput()],
    });
    expect(sunday.weeks).toEqual([
      { weekStart: "2025-12-28", planned: 3, completed: 0, partial: 0, missed: 3, pending: 0, rate: 0 },
      { weekStart: "2026-01-04", planned: 1, completed: 0, partial: 0, missed: 1, pending: 0, rate: 0 },
    ]);
  });

  it("excludes archived habits and ignores ineligible, restored, skip, and planned-break logs", () => {
    const archived = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      weekStartsOn: 1,
      habits: [habitInput({ isActive: false, logs: [log("2026-01-01")] })],
    });
    expect(archived).toMatchObject({
      habitsIncluded: 0,
      archivedHabitsExcluded: 1,
      weeks: [],
      totals: { planned: 0, completed: 0, partial: 0, missed: 0, rate: null },
    });

    const filtered = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-04",
      weekStartsOn: 1,
      habits: [
        habitInput({
          restoredDates: ["2026-01-02"],
          logs: [
            log("2026-01-01", { source: "import" }),
            log("2026-01-02"),
            log("2026-01-03", { isSkip: true }),
            log("2026-01-04", { plannedBreak: true }),
          ],
        }),
      ],
    });
    expect(filtered.weeks).toEqual([]);
    expect(filtered.totals).toEqual({
      planned: 0,
      completed: 0,
      partial: 0,
      missed: 0,
      pending: 0,
      rate: null,
    });
  });

  it("merges per-account summaries into one weekly total", () => {
    const first = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      weekStartsOn: 1,
      habits: [habitInput({ logs: [log("2026-01-01")] })],
    });
    const second = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      weekStartsOn: 1,
      habits: [
        habitInput({
          habitId: "habit-2",
          schedules: [schedule({ id: "sched-2", habitId: "habit-2" })],
          logs: [
            log("2026-01-01", { habitId: "habit-2" }),
            log("2026-01-02", { habitId: "habit-2" }),
          ],
        }),
      ],
    });
    const archived = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      weekStartsOn: 1,
      habits: [habitInput({ habitId: "archived", isActive: false })],
    });

    const merged = mergeFollowThrough([first, second, archived]);
    expect(merged).toEqual({
      weeks: [
        { weekStart: "2025-12-29", planned: 4, completed: 3, partial: 0, missed: 1, pending: 0, rate: 0.75 },
      ],
      totals: { planned: 4, completed: 3, partial: 0, missed: 1, pending: 0, rate: 0.75 },
      habitsIncluded: 2,
      archivedHabitsExcluded: 1,
    });
  });
});

describe("follow-through opportunity exclusions", () => {
  const totalsOf = (summary: ReturnType<typeof summarizeFollowThrough>) =>
    summary.totals;

  it("excludes a skip log's date from planned and missed opportunities", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-05",
      weekStartsOn: 1,
      habits: [
        habitInput({
          logs: [log("2026-01-03", { status: 0, isSkip: true })],
        }),
      ],
    });
    expect(summary.totals).toEqual({
      planned: 4,
      completed: 0,
      partial: 0,
      missed: 4,
      pending: 0,
      rate: 0,
    });
  });

  it("excludes isSkip and plannedBreak log dates", () => {
    const skip = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [habitInput({ logs: [log("2026-01-02", { isSkip: true })] })],
    });
    expect(totalsOf(skip)).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });

    const plannedBreak = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [habitInput({ logs: [log("2026-01-02", { plannedBreak: true })] })],
    });
    expect(totalsOf(plannedBreak)).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });
  });

  it("excludes restored-history dates even when a valid log exists", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [
        habitInput({
          restoredDates: ["2026-01-02"],
          logs: [log("2026-01-02")],
        }),
      ],
    });
    expect(totalsOf(summary)).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });
  });

  it("excludes ineligible-source log dates", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [habitInput({ logs: [log("2026-01-02", { source: "import" })] })],
    });
    expect(totalsOf(summary)).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });
  });

  it("counts genuinely missed unlogged scheduled dates as planned and missed", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [habitInput()],
    });
    expect(totalsOf(summary)).toEqual({
      planned: 3,
      completed: 0,
      partial: 0,
      missed: 3,
      pending: 0,
      rate: 0,
    });
  });

  it("keeps incomplete-day opportunities pending and excludes a skip log on the incomplete day", () => {
    const pending = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      incompleteLocalDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [habitInput()],
    });
    expect(totalsOf(pending)).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 1,
      rate: 0,
    });

    const skipped = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      incompleteLocalDate: "2026-01-03",
      weekStartsOn: 1,
      habits: [habitInput({ logs: [log("2026-01-03", { isSkip: true })] })],
    });
    expect(totalsOf(skipped)).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });
  });

  it("mixes valid and excluded opportunities and reconciles totals with week sums", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-05",
      weekStartsOn: 1,
      habits: [
        habitInput({
          restoredDates: ["2026-01-04"],
          logs: [
            log("2026-01-01"),
            log("2026-01-02", { status: 0.5 }),
            log("2026-01-03", { isSkip: true }),
          ],
        }),
      ],
    });
    expect(summary.totals).toEqual({
      planned: 3,
      completed: 1,
      partial: 1,
      missed: 1,
      pending: 0,
      rate: 1 / 3,
    });
    expect(summary.weeks.reduce((sum, week) => sum + week.planned, 0)).toBe(
      summary.totals.planned
    );
    expect(summary.weeks.reduce((sum, week) => sum + week.completed, 0)).toBe(
      summary.totals.completed
    );
    expect(summary.weeks.reduce((sum, week) => sum + week.partial, 0)).toBe(
      summary.totals.partial
    );
    expect(summary.weeks.reduce((sum, week) => sum + week.missed, 0)).toBe(
      summary.totals.missed
    );
    expect(summary.weeks.reduce((sum, week) => sum + week.pending, 0)).toBe(
      summary.totals.pending
    );
  });

  it("excludes a skipped Monday on a non-daily weekly schedule", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-25",
      weekStartsOn: 1,
      habits: [
        habitInput({
          schedules: [schedule({ cadence: "weekly", weekdays: [1] })],
          logs: [log("2026-01-12", { isSkip: true })],
        }),
      ],
    });
    expect(summary.weeks).toEqual([
      { weekStart: "2026-01-05", planned: 1, completed: 0, partial: 0, missed: 1, pending: 0, rate: 0 },
      { weekStart: "2026-01-19", planned: 1, completed: 0, partial: 0, missed: 1, pending: 0, rate: 0 },
    ]);
    expect(summary.totals).toEqual({
      planned: 2,
      completed: 0,
      partial: 0,
      missed: 2,
      pending: 0,
      rate: 0,
    });
  });
});

describe("complete local day helpers", () => {
  const cases = [
    {
      name: "UTC",
      timezone: "UTC",
      midnight: "2026-01-15T00:00:00.000Z",
      oneMsBefore: "2026-01-14T23:59:59.999Z",
      midDay: "2026-01-15T12:00:00.000Z",
    },
    {
      name: "Pacific/Kiritimati (UTC+14)",
      timezone: "Pacific/Kiritimati",
      midnight: "2026-01-14T10:00:00.000Z",
      oneMsBefore: "2026-01-14T09:59:59.999Z",
      midDay: "2026-01-15T00:00:00.000Z",
    },
    {
      name: "America/Los_Angeles (UTC-8)",
      timezone: "America/Los_Angeles",
      midnight: "2026-01-15T08:00:00.000Z",
      oneMsBefore: "2026-01-15T07:59:59.999Z",
      midDay: "2026-01-15T20:00:00.000Z",
    },
  ];

  it("treats local midnight as a complete boundary and mid-day as partially observed", () => {
    for (const c of cases) {
      expect(firstCompleteLocalDate(c.midnight, c.timezone), `${c.name} start midnight`).toBe(
        "2026-01-15"
      );
      expect(lastCompleteLocalDate(c.midnight, c.timezone), `${c.name} end midnight`).toBe(
        "2026-01-14"
      );
      expect(
        partialObservedLocalDate(c.midnight, c.timezone),
        `${c.name} midnight partial`
      ).toBeUndefined();

      expect(firstCompleteLocalDate(c.oneMsBefore, c.timezone), `${c.name} start before`).toBe(
        "2026-01-15"
      );
      expect(lastCompleteLocalDate(c.oneMsBefore, c.timezone), `${c.name} end before`).toBe(
        "2026-01-13"
      );
      expect(
        partialObservedLocalDate(c.oneMsBefore, c.timezone),
        `${c.name} before partial`
      ).toBe("2026-01-14");

      expect(firstCompleteLocalDate(c.midDay, c.timezone), `${c.name} start mid-day`).toBe(
        "2026-01-16"
      );
      expect(lastCompleteLocalDate(c.midDay, c.timezone), `${c.name} end mid-day`).toBe(
        "2026-01-14"
      );
      expect(partialObservedLocalDate(c.midDay, c.timezone), `${c.name} mid-day partial`).toBe(
        "2026-01-15"
      );
    }
  });
});

describe("return-window completeness boundaries", () => {
  const baseAccount = account({
    userId: "boundary",
    createdAt: "2025-12-01T12:00:00Z",
    signupWeek: utcWeekStart("2025-12-01T12:00:00Z"),
    firstHabitAt: "2025-12-01T12:05:00Z",
    firstValidCheckInDate: "2026-01-01",
    meaningfulDates: new Set(["2026-01-08", "2026-01-31"]),
  });
  const funnelAt = (through: string) =>
    buildActivationFunnel({ accounts: [baseAccount], through });

  it("keeps a 7-day return window in progress until its last local day has fully elapsed", () => {
    expect(funnelAt("2026-01-08T23:59:59.999Z").return7).toEqual({
      eligible: 0,
      returned: 0,
      inProgress: 1,
      rate: null,
    });
    expect(funnelAt("2026-01-09T00:00:00.000Z").return7).toEqual({
      eligible: 1,
      returned: 1,
      inProgress: 0,
      rate: 1,
    });
    expect(funnelAt("2026-01-09T00:00:01.000Z").return7).toEqual({
      eligible: 1,
      returned: 1,
      inProgress: 0,
      rate: 1,
    });
  });

  it("keeps a 30-day return window in progress until its last local day has fully elapsed", () => {
    expect(funnelAt("2026-01-31T23:59:59.999Z").return30).toEqual({
      eligible: 0,
      returned: 0,
      inProgress: 1,
      rate: null,
    });
    expect(funnelAt("2026-02-01T00:00:00.000Z").return30).toEqual({
      eligible: 1,
      returned: 1,
      inProgress: 0,
      rate: 1,
    });
    expect(funnelAt("2026-02-01T00:00:01.000Z").return30).toEqual({
      eligible: 1,
      returned: 1,
      inProgress: 0,
      rate: 1,
    });
  });
});

describe("first valid check-in gating", () => {
  const through = "2026-04-01T00:00:00Z";
  const base = {
    createdAt: "2026-01-01T12:00:00Z",
    signupWeek: utcWeekStart("2026-01-01T12:00:00Z"),
  };

  it("returns the earliest valid date on or after the first habit local date and on or before through", () => {
    expect(
      firstObservedValidCheckInDate({
        validDates: ["2026-01-04", "2026-01-05", "2026-01-06"],
        timezone: "UTC",
        firstHabitAt: "2026-01-05T12:00:00Z",
        through: "2026-01-06T12:00:00Z",
      })
    ).toBe("2026-01-05");
    expect(
      firstObservedValidCheckInDate({
        validDates: ["2026-01-05"],
        timezone: "UTC",
        firstHabitAt: null,
        through: "2026-01-06T12:00:00Z",
      })
    ).toBeNull();
  });

  it("ignores a check-in before the first habit's local date and counts one within the window", () => {
    const before = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "before",
          firstHabitAt: "2026-01-05T12:00:00Z",
          firstValidCheckInDate: "2026-01-04",
        }),
      ],
      through,
    });
    expect(before.firstValidCheckIn).toEqual({
      count: 0,
      rateFromRegistered: 0,
      rateFromFirstHabit: 0,
    });
    expect(before.return7).toEqual({ eligible: 0, returned: 0, inProgress: 0, rate: null });

    const within = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "within",
          firstHabitAt: "2026-01-05T12:00:00Z",
          firstValidCheckInDate: "2026-01-05",
        }),
      ],
      through,
    });
    expect(within.firstValidCheckIn).toEqual({
      count: 1,
      rateFromRegistered: 1,
      rateFromFirstHabit: 1,
    });
  });

  it("ignores a check-in after the through date", () => {
    const funnel = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "after",
          firstHabitAt: "2026-01-05T12:00:00Z",
          firstValidCheckInDate: "2026-01-10",
        }),
      ],
      through: "2026-01-10T00:00:00Z",
    });
    expect(funnel.firstValidCheckIn).toEqual({
      count: 0,
      rateFromRegistered: 0,
      rateFromFirstHabit: 0,
    });
  });

  it("never lets an early check-in push rateFromFirstHabit above 1", () => {
    const funnel = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "early",
          firstHabitAt: "2026-01-05T12:00:00Z",
          firstValidCheckInDate: "2026-01-01",
        }),
        account({
          ...base,
          userId: "valid",
          firstHabitAt: "2026-01-05T12:00:00Z",
          firstValidCheckInDate: "2026-01-06",
        }),
      ],
      through,
    });
    expect(funnel.firstValidCheckIn).toEqual({
      count: 1,
      rateFromRegistered: 0.5,
      rateFromFirstHabit: 0.5,
    });
    expect(funnel.firstValidCheckIn.rateFromFirstHabit!).toBeLessThanOrEqual(1);
  });

  it("counts a check-in on the partial current local day while the return window stays in progress", () => {
    const funnel = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "partial",
          firstHabitAt: "2026-03-25T12:00:00Z",
          firstValidCheckInDate: "2026-04-01",
        }),
      ],
      through: "2026-04-01T12:00:00Z",
    });
    expect(funnel.firstValidCheckIn).toEqual({
      count: 1,
      rateFromRegistered: 1,
      rateFromFirstHabit: 1,
    });
    expect(funnel.return7).toEqual({ eligible: 0, returned: 0, inProgress: 1, rate: null });
  });

  it("does not count accounts without a valid check-in or without an observed first habit", () => {
    const funnel = buildActivationFunnel({
      accounts: [
        account({
          ...base,
          userId: "none",
          firstHabitAt: "2026-01-05T12:00:00Z",
          firstValidCheckInDate: null,
        }),
        account({
          ...base,
          userId: "no-habit",
          firstHabitAt: null,
          firstValidCheckInDate: "2026-01-05",
        }),
        account({
          ...base,
          userId: "habit-at-through",
          firstHabitAt: through,
          firstValidCheckInDate: "2026-01-05",
        }),
      ],
      through,
    });
    expect(funnel.firstHabit).toEqual({ count: 1, rate: 1 / 3 });
    expect(funnel.firstValidCheckIn).toEqual({
      count: 0,
      rateFromRegistered: 0,
      rateFromFirstHabit: 0,
    });
  });
});

describe("lastCompleteLocalDateRange", () => {
  const instant = "2026-01-10T20:00:00Z";

  it("returns exactly `days` fully elapsed local dates across timezones", () => {
    expect(lastCompleteLocalDateRange(instant, "UTC", 90)).toEqual({
      startDate: "2025-10-12",
      endDate: "2026-01-09",
    });
    expect(lastCompleteLocalDateRange(instant, "Pacific/Kiritimati", 90)).toEqual({
      startDate: "2025-10-13",
      endDate: "2026-01-10",
    });
    expect(lastCompleteLocalDateRange(instant, "America/Los_Angeles", 90)).toEqual({
      startDate: "2025-10-12",
      endDate: "2026-01-09",
    });
    expect(lastCompleteLocalDateRange(instant, "Australia/Sydney", 90).endDate).toBe("2026-01-10");
    expect(lastCompleteLocalDateRange("2026-01-11T00:00:00Z", "UTC", 90)).toEqual({
      startDate: "2025-10-13",
      endDate: "2026-01-10",
    });
  });

  it("supports a single day and spans days - 1 between the endpoints", () => {
    const single = lastCompleteLocalDateRange(instant, "UTC", 1);
    expect(single.startDate).toBe(single.endDate);
    const range = lastCompleteLocalDateRange(instant, "UTC", 90);
    expect(daysBetween(range.startDate, range.endDate)).toBe(89);
  });

  it("rejects non-positive or non-integer day counts", () => {
    expect(() => lastCompleteLocalDateRange(instant, "UTC", 0)).toThrow(RangeError);
    expect(() => lastCompleteLocalDateRange(instant, "UTC", 1.5)).toThrow(RangeError);
  });
});

describe("signup cohort window completeness boundaries", () => {
  const cohortAccount = (meaningfulDates: string[]) =>
    account({
      userId: "cohort-boundary",
      createdAt: "2026-01-05T12:00:00Z",
      signupWeek: "2026-01-05",
      meaningfulDates: new Set(meaningfulDates),
    });

  it("keeps week 1 in progress until local day 7 has fully elapsed", () => {
    expect(
      buildSignupCohorts({
        through: "2026-01-12T23:59:59.999Z",
        accounts: [cohortAccount(["2026-01-12"])],
      })[0]!.week1
    ).toEqual({ eligible: 0, retained: 0, inProgress: 1, rate: null });
    expect(
      buildSignupCohorts({
        through: "2026-01-13T00:00:00.000Z",
        accounts: [cohortAccount(["2026-01-12"])],
      })[0]!.week1
    ).toEqual({ eligible: 1, retained: 1, inProgress: 0, rate: 1 });
    expect(
      buildSignupCohorts({
        through: "2026-01-13T00:00:01.000Z",
        accounts: [cohortAccount(["2026-01-12"])],
      })[0]!.week1
    ).toEqual({ eligible: 1, retained: 1, inProgress: 0, rate: 1 });
  });

  it("keeps week 4 in progress until local day 28 has fully elapsed", () => {
    expect(
      buildSignupCohorts({
        through: "2026-02-02T23:59:59.999Z",
        accounts: [cohortAccount(["2026-02-02"])],
      })[0]!.week4
    ).toEqual({ eligible: 0, retained: 0, inProgress: 1, rate: null });
    expect(
      buildSignupCohorts({
        through: "2026-02-03T00:00:00.000Z",
        accounts: [cohortAccount(["2026-02-02"])],
      })[0]!.week4
    ).toEqual({ eligible: 1, retained: 1, inProgress: 0, rate: 1 });
    expect(
      buildSignupCohorts({
        through: "2026-02-03T00:00:01.000Z",
        accounts: [cohortAccount(["2026-02-02"])],
      })[0]!.week4
    ).toEqual({ eligible: 1, retained: 1, inProgress: 0, rate: 1 });
  });

  it("keeps day 29+ in progress until local day 29 has fully elapsed", () => {
    expect(
      buildSignupCohorts({
        through: "2026-02-03T23:59:59.999Z",
        accounts: [cohortAccount(["2026-02-03"])],
      })[0]!.later
    ).toEqual({ eligible: 0, retained: 0, inProgress: 1, rate: null });
    expect(
      buildSignupCohorts({
        through: "2026-02-04T00:00:00.000Z",
        accounts: [cohortAccount(["2026-02-03"])],
      })[0]!.later
    ).toEqual({ eligible: 1, retained: 1, inProgress: 0, rate: 1 });
    expect(
      buildSignupCohorts({
        through: "2026-02-04T00:00:01.000Z",
        accounts: [cohortAccount(["2026-02-03"])],
      })[0]!.later
    ).toEqual({ eligible: 1, retained: 1, inProgress: 0, rate: 1 });
  });
});

describe("cohort week keys", () => {
  it("accepts only valid UTC Monday keys", () => {
    expect(cohortWeekKey("2027-01-04")).toBe("2027-01-04");
    expect(cohortWeekKey("2027-01-05")).toBeNull();
    expect(cohortWeekKey("not-a-date")).toBeNull();
    expect(cohortWeekKey("2026-02-30")).toBeNull();
    expect(cohortWeekKey(null)).toBeNull();
    expect(cohortWeekKey(undefined)).toBeNull();
    expect(cohortWeekKey("")).toBeNull();

    expect(isUtcMondayWeekStart("2027-01-04")).toBe(true);
    expect(isUtcMondayWeekStart("2027-01-05")).toBe(false);
    expect(isUtcMondayWeekStart("not-a-date")).toBe(false);
    expect(isUtcMondayWeekStart("2026-02-30")).toBe(false);
  });
});

describe("follow-through pending today", () => {
  const secondHabit = (logs: AccountHabitLog[]) =>
    habitInput({
      habitId: "habit-2",
      schedules: [schedule({ id: "sched-2", habitId: "habit-2" })],
      logs,
    });

  it("keeps unfinished current-day opportunities pending instead of missed", () => {
    const summary = summarizeFollowThrough({
      startDate: "2026-01-01",
      endDate: "2026-01-05",
      incompleteLocalDate: "2026-01-05",
      weekStartsOn: 1,
      habits: [habitInput(), secondHabit([log("2026-01-05", { habitId: "habit-2" })])],
    });

    expect(summary.weeks).toEqual([
      {
        weekStart: "2025-12-29",
        planned: 8,
        completed: 0,
        partial: 0,
        missed: 8,
        pending: 0,
        rate: 0,
      },
      {
        weekStart: "2026-01-05",
        planned: 1,
        completed: 1,
        partial: 0,
        missed: 0,
        pending: 1,
        rate: 1,
      },
    ]);
    expect(summary.totals).toEqual({
      planned: 9,
      completed: 1,
      partial: 0,
      missed: 8,
      pending: 1,
      rate: 1 / 9,
    });
    expect(summary.weeks.reduce((sum, week) => sum + week.pending, 0)).toBe(
      summary.totals.pending
    );
  });

  it("sums pending opportunities when merging per-account summaries", () => {
    const first = summarizeFollowThrough({
      startDate: "2026-01-05",
      endDate: "2026-01-05",
      incompleteLocalDate: "2026-01-05",
      weekStartsOn: 1,
      habits: [habitInput()],
    });
    const second = summarizeFollowThrough({
      startDate: "2026-01-05",
      endDate: "2026-01-05",
      incompleteLocalDate: "2026-01-05",
      weekStartsOn: 1,
      habits: [habitInput(), secondHabit([])],
    });

    const merged = mergeFollowThrough([first, second]);
    expect(merged.weeks).toEqual([
      {
        weekStart: "2026-01-05",
        planned: 0,
        completed: 0,
        partial: 0,
        missed: 0,
        pending: 3,
        rate: null,
      },
    ]);
    expect(merged.totals).toEqual({
      planned: 0,
      completed: 0,
      partial: 0,
      missed: 0,
      pending: 3,
      rate: null,
    });
  });
});

describe("cumulative activation and cohorts", () => {
  it("counts accounts created long before a short window's start when building through its as-of date", () => {
    const through = "2026-03-31T00:00:00.000Z";
    const createdAt = "2026-01-30T12:00:00.000Z";
    const oldAccount = account({
      userId: "old-account",
      createdAt,
      signupWeek: utcWeekStart(createdAt),
      firstHabitAt: "2026-01-30T12:05:00.000Z",
      firstValidCheckInDate: "2026-01-30",
      meaningfulDates: new Set(["2026-01-30", "2026-02-01"]),
    });

    const funnel = buildActivationFunnel({ accounts: [oldAccount], through });
    expect(funnel.registered).toBe(1);
    expect(funnel.firstValidCheckIn.count).toBe(1);
    expect(funnel.return7).toEqual({ eligible: 1, returned: 1, inProgress: 0, rate: 1 });

    const cohorts = buildSignupCohorts({ accounts: [oldAccount], through });
    expect(cohorts).toHaveLength(1);
    expect(cohorts[0]!.weekStart).toBe("2026-01-26");
    expect(cohorts[0]!.size).toBe(1);
  });
});

describe("rewards reporting", () => {
  it("summarizes authoritative earn/reversal/adjustment rows and achievements within range", () => {
    const summary = summarizeRewards({
      startDay: "2026-01-01",
      endDay: "2026-01-04",
      transactions: [
        { kind: "earn", amount: 10, day: "2026-01-02" },
        { kind: "earn", amount: 10, day: "2026-01-03" },
        { kind: "reversal", amount: -10, day: "2026-01-03" },
        { kind: "adjustment", amount: 5, day: "2026-01-04" },
        { kind: "spend", amount: -4, day: "2026-01-04" },
        { kind: "refund", amount: 4, day: "2026-01-04" },
        { kind: "earn", amount: 100, day: "2025-12-31" },
      ],
      achievements: [
        { code: "first-mark", day: "2026-01-02" },
        { code: "rooted", day: "2026-01-03" },
        { code: "unknown-code", day: "2026-01-03" },
        { code: "first-mark", day: "2025-12-31" },
      ],
    });

    expect(summary.habitEarn).toEqual({
      grossEarned: 20,
      reversed: 10,
      adjustments: 5,
      netEarned: 15,
      earnCount: 2,
      reversalCount: 1,
    });
    expect(summary.transactions).toEqual([
      { day: "2026-01-02", kind: "earn", description: "Habit completed", amount: 10 },
      { day: "2026-01-03", kind: "earn", description: "Habit completed", amount: 10 },
      { day: "2026-01-03", kind: "reversal", description: "Habit completion reversed", amount: -10 },
      { day: "2026-01-04", kind: "adjustment", description: "Balance adjustment", amount: 5 },
    ]);
    expect(summary.transactions.reduce((sum, row) => sum + row.amount, 0)).toBe(
      summary.habitEarn.netEarned
    );
    expect(summary.milestoneEarn.state).toBe("not_instrumented");
    expect(summary.milestoneEarn.note.length).toBeGreaterThan(0);
    expect(summary.spending.state).toBe("not_instrumented");
    expect(summary.spending.note.length).toBeGreaterThan(0);
    expect(summary.achievements).toEqual({
      total: 3,
      byCode: [
        { code: "first-mark", name: "First Mark", count: 1 },
        { code: "rooted", name: "Rooted", count: 1 },
        { code: "unknown-code", name: "unknown-code", count: 1 },
      ],
    });
    expect(summary.trend).toEqual([
      { day: "2026-01-02", habitNet: 10, achievements: 1 },
      { day: "2026-01-03", habitNet: 0, achievements: 2 },
      { day: "2026-01-04", habitNet: 5, achievements: 0 },
    ]);
  });

  it("returns zero-valued measured totals without fabricating uninstrumented rewards", () => {
    const summary = summarizeRewards({
      startDay: "2026-01-01",
      endDay: "2026-01-02",
      transactions: [],
      achievements: [],
    });
    expect(summary.habitEarn).toEqual({
      grossEarned: 0,
      reversed: 0,
      adjustments: 0,
      netEarned: 0,
      earnCount: 0,
      reversalCount: 0,
    });
    expect(summary.achievements).toEqual({ total: 0, byCode: [] });
    expect(summary.transactions).toEqual([]);
    expect(summary.trend).toEqual([]);
    expect(summary.milestoneEarn.state).toBe("not_instrumented");
    expect(summary.spending.state).toBe("not_instrumented");
  });

  it("lists owner perk credits without changing same-day habit earnings or adjustments", () => {
    const day = "2026-01-04";
    const summary = summarizeRewards({
      startDay: day,
      endDay: day,
      transactions: [
        { kind: "earn", source: "manual", amount: 10, day },
        { kind: "adjustment", source: null, amount: 5, day },
        { kind: "adjustment", source: "owner_perk", amount: 25, day },
        { kind: "adjustment", amount: -3, day },
      ],
      achievements: [],
    });

    expect(summary.habitEarn).toEqual({
      grossEarned: 10,
      reversed: 0,
      adjustments: 2,
      netEarned: 12,
      earnCount: 1,
      reversalCount: 0,
    });
    expect(summary.trend).toEqual([{ day, habitNet: 12, achievements: 0 }]);
    expect(summary.transactions).toEqual([
      { day, kind: "earn", description: "Habit completed", amount: 10 },
      { day, kind: "adjustment", description: "Balance adjustment", amount: 5 },
      { day, kind: "adjustment", description: "Owner perk credit (not habit earnings)", amount: 25 },
      { day, kind: "adjustment", description: "Balance adjustment", amount: -3 },
    ]);
  });

  it("records positive and negative adjustments as signed ledger rows", () => {
    const positive = summarizeRewards({
      startDay: "2026-01-01",
      endDay: "2026-01-31",
      transactions: [{ kind: "adjustment", amount: 5, day: "2026-01-04" }],
      achievements: [],
    });
    expect(positive.habitEarn).toEqual({
      grossEarned: 0,
      reversed: 0,
      adjustments: 5,
      netEarned: 5,
      earnCount: 0,
      reversalCount: 0,
    });
    expect(positive.transactions).toEqual([
      { day: "2026-01-04", kind: "adjustment", description: "Balance adjustment", amount: 5 },
    ]);

    const negative = summarizeRewards({
      startDay: "2026-01-01",
      endDay: "2026-01-31",
      transactions: [{ kind: "adjustment", amount: -3, day: "2026-01-04" }],
      achievements: [],
    });
    expect(negative.habitEarn).toEqual({
      grossEarned: 0,
      reversed: 0,
      adjustments: -3,
      netEarned: -3,
      earnCount: 0,
      reversalCount: 0,
    });
    expect(negative.transactions).toEqual([
      { day: "2026-01-04", kind: "adjustment", description: "Balance adjustment", amount: -3 },
    ]);
  });

  it("reconciles earn, reversal and signed adjustments with the ledger row sum", () => {
    const summary = summarizeRewards({
      startDay: "2026-01-01",
      endDay: "2026-01-31",
      transactions: [
        { kind: "earn", amount: 10, day: "2026-01-02" },
        { kind: "reversal", amount: -10, day: "2026-01-03" },
        { kind: "adjustment", amount: 5, day: "2026-01-04" },
        { kind: "adjustment", amount: -3, day: "2026-01-05" },
      ],
      achievements: [],
    });
    expect(summary.habitEarn).toEqual({
      grossEarned: 10,
      reversed: 10,
      adjustments: 2,
      netEarned: 2,
      earnCount: 1,
      reversalCount: 1,
    });
    expect(summary.transactions.map((row) => row.amount)).toEqual([10, -10, 5, -3]);
    expect(summary.transactions.reduce((sum, row) => sum + row.amount, 0)).toBe(
      summary.habitEarn.netEarned
    );
  });
});
