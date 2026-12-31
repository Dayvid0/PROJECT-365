import { rmSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-achievements-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import { workspaceBackupSchema } from "@/domain/backup";
import {
  ACHIEVEMENT_DEFINITIONS,
  achievementsLaunchDate,
  evaluateAchievements,
  habitAchievementData,
  isAchievementSessionEligible,
} from "@/domain/achievements";
import { addDays, localDateForInstant } from "@/domain/schedule";
import type { HabitLog, HabitSchedule } from "@/domain/types";
import {
  achievementRepository,
  evaluateHabitAchievements,
  evaluateHabitsAchievements,
  getAchievementsOverview,
  getHabitAchievementSummaries,
  listUserAchievements,
  syncUserAchievements,
} from "@/server/dal/achievement-repository";
import { resolveRepository } from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import {
  db,
  habitLogs,
  habits,
  libsqlClient,
  resolveRuleVersions,
  restoreBaseline,
  restoreHistory,
  userAchievements,
  users,
} from "@/server/db";

/** Aligned with the documented achievement launch date. */
const RULE_LAUNCH = "2026-01-01";
/** Local "today" used for every evaluation; kept in the past for determinism. */
const TODAY = "2026-12-30";
/**
 * The restore baseline is written from the wall clock (the restore path has no
 * `today` option), so the baseline date is the real current local date. This is
 * the ONLY wall-clock read in this file; every achievement evaluation below
 * passes an explicit fixed `today`.
 */
const restoreDateToday = () => localDateForInstant(new Date(), "UTC", 0);

const schedule = (overrides: Record<string, unknown> = {}) => ({
  cadence: "daily" as const,
  weekdays: [] as number[],
  timesPerDay: 1,
  dayStartMinute: 0,
  effectiveFrom: TODAY,
  anchorDate: TODAY,
  timezone: "UTC",
  ...overrides,
});

async function createUser(id: string, timezone = "UTC") {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone })
    .onConflictDoNothing();
}

async function createHabit(
  userId: string,
  name: string,
  scheduleOverrides: Record<string, unknown> = {}
) {
  return workspaceRepository.createHabit(userId, {
    name,
    category: "health",
    color: "#237140",
    order: 0,
    isActive: true,
    kind: "check_in",
    schedule: schedule(scheduleOverrides),
  } as Parameters<typeof workspaceRepository.createHabit>[1]);
}

function logRow(
  userId: string,
  habitId: string,
  date: string,
  status: 0 | 0.5 | 1,
  options: { occurrence?: number; source?: HabitLog["source"] } = {}
) {
  const occurrence = options.occurrence ?? 1;
  return {
    id: `${userId}|${habitId}|${date}|${occurrence}`,
    userId,
    habitId,
    date,
    occurrence,
    status,
    source: options.source ?? ("manual" as const),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/** Direct inserts bypass mutation-time evaluation (used to seed many sessions). */
async function insertLogs(
  userId: string,
  habitId: string,
  dates: string[],
  options: { occurrence?: number; source?: HabitLog["source"] } = {}
) {
  if (!dates.length) return;
  await db.insert(habitLogs).values(dates.map((date) => logRow(userId, habitId, date, 1, options)));
}

async function writeLog(
  userId: string,
  habitId: string,
  date: string,
  status: 0 | 0.5 | 1,
  options: { occurrence?: number; source?: HabitLog["source"] } = {}
) {
  return workspaceRepository.upsertLogs(userId, [
    {
      habitId,
      date,
      occurrence: options.occurrence ?? 1,
      status,
      source: options.source ?? "manual",
      updatedAt: new Date().toISOString(),
    },
  ]);
}

/** Inclusive list of consecutive local dates. */
function dateRange(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

async function earnedCodes(userId: string, habitId: string) {
  const rows = await db
    .select({ code: userAchievements.achievementCode })
    .from(userAchievements)
    .where(and(eq(userAchievements.userId, userId), eq(userAchievements.habitId, habitId)));
  return rows.map((row) => row.code).sort();
}

async function summaryFor(userId: string, habitId: string, today = TODAY) {
  const summaries = await getHabitAchievementSummaries(userId, db, { today });
  const summary = summaries.find((item) => item.habitId === habitId);
  if (!summary) throw new Error("Habit summary not found.");
  return summary;
}

beforeAll(async () => {
  // The achievement launch date is REQUIRED (no fallback): every repository path
  // in this file evaluates against this explicit env value.
  process.env.ACHIEVEMENTS_LAUNCH_DATE = RULE_LAUNCH;
  // Fixed wall clock so no assertion depends on the real date. Only Date is
  // faked (timers keep running), and every evaluation below also passes an
  // explicit `today`.
  vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(resolveRuleVersions).values({
    version: 1,
    pointsPerQualifyingDay: 10,
    effectiveFromDate: RULE_LAUNCH,
    isActive: true,
  });
});

afterAll(() => {
  vi.useRealTimers();
  delete process.env.ACHIEVEMENTS_LAUNCH_DATE;
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("achievement definitions and launch date", () => {
  it("seeds the five permanent milestones with the documented thresholds", async () => {
    const definitions = await achievementRepository.getAchievementDefinitions();
    expect(definitions.map((definition) => [definition.code, definition.threshold])).toEqual([
      ["first-mark", 5],
      ["building-rhythm", 10],
      ["rooted", 25],
      ["resilient", 50],
      ["unshakeable", 100],
    ]);
    expect(definitions.map((definition) => definition.name)).toEqual([
      "First Mark",
      "Building Rhythm",
      "Rooted",
      "Resilient",
      "Unshakeable",
    ]);
    expect(ACHIEVEMENT_DEFINITIONS).toHaveLength(5);
  });

  it("requires ACHIEVEMENTS_LAUNCH_DATE and never falls back to an assumed date", () => {
    // No fallback: an unset launch date is "unknown", which blocks new awards.
    expect(achievementsLaunchDate({})).toBeNull();
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: "" })).toBeNull();
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: "   " })).toBeNull();
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: "not-a-date" })).toBeNull();
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: "2026-13-99" })).toBeNull();
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: "01/01/2026" })).toBeNull();
    // A valid override is used verbatim (and trimmed).
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: "2026-12-01" })).toBe(
      "2026-12-01"
    );
    expect(achievementsLaunchDate({ ACHIEVEMENTS_LAUNCH_DATE: " 2026-12-01 " })).toBe(
      "2026-12-01"
    );
  });
});

describe("milestone thresholds", () => {
  it("awards First Mark, Building Rhythm, Rooted, Resilient and Unshakeable at 5/10/25/50/100 sessions", async () => {
    const user = "ach-thresholds";
    await createUser(user);
    const habit = await createHabit(user, "Threshold habit", { effectiveFrom: "2026-02-01" });
    const dates = dateRange("2026-02-01", 100);

    // Four sessions are not enough for any milestone.
    await insertLogs(user, habit.id, dates.slice(0, 4));
    expect(await evaluateHabitAchievements(db, user, habit.id, { today: TODAY })).toMatchObject({
      totalSessions: 4,
      awarded: [],
    });
    expect(await earnedCodes(user, habit.id)).toEqual([]);

    // The fifth session reaches First Mark, dated on that session.
    await insertLogs(user, habit.id, [dates[4]!]);
    const first = await evaluateHabitAchievements(db, user, habit.id, { today: TODAY });
    expect(first?.awarded).toEqual([
      { code: "first-mark", threshold: 5, earnedDate: dates[4], streakAtAward: 5 },
    ]);

    // Grow to every remaining threshold.
    await insertLogs(user, habit.id, dates.slice(5));
    const rest = await evaluateHabitAchievements(db, user, habit.id, { today: TODAY });
    expect(rest?.totalSessions).toBe(100);
    expect(rest?.awarded.map((reach) => reach.code)).toEqual([
      "building-rhythm",
      "rooted",
      "resilient",
      "unshakeable",
    ]);

    const records = await listUserAchievements(user);
    const byCode = new Map(records.map((record) => [record.achievementCode, record]));
    expect(records).toHaveLength(5);
    expect(byCode.get("first-mark")).toMatchObject({
      earnedDate: dates[4],
      streakAtAward: 5,
      habitNameSnapshot: "Threshold habit",
      ruleVersion: 1,
    });
    expect(byCode.get("building-rhythm")).toMatchObject({
      earnedDate: dates[9],
      streakAtAward: 10,
    });
    expect(byCode.get("rooted")).toMatchObject({ earnedDate: dates[24], streakAtAward: 25 });
    expect(byCode.get("resilient")).toMatchObject({ earnedDate: dates[49], streakAtAward: 50 });
    expect(byCode.get("unshakeable")).toMatchObject({
      earnedDate: dates[99],
      streakAtAward: 100,
    });

    // Every milestone was reached; no next milestone remains.
    const summary = await summaryFor(user, habit.id);
    expect(summary.totalSessions).toBe(100);
    expect(summary.nextMilestone).toBeNull();
    expect(summary.progress).toBeNull();
    expect(summary.earnedCodes).toHaveLength(5);
  });

  it("awards no RESOLVE for milestones", async () => {
    const user = "ach-no-resolve";
    await createUser(user);
    const habit = await createHabit(user, "No resolve habit", { effectiveFrom: "2026-12-26" });

    for (const date of dateRange("2026-12-26", 5)) {
      const result = await writeLog(user, habit.id, date, 1);
      expect(result.achievements.length === 0 || result.achievements[0]?.code === "first-mark").toBe(
        true
      );
    }

    const records = await listUserAchievements(user);
    expect(records.map((record) => record.achievementCode)).toEqual(["first-mark"]);
    // Five qualifying habit days earn 5 × 10 RESOLVE from the ledger only —
    // the milestone itself adds nothing.
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 50,
      lifetimeEarned: 50,
      lifetimeSpent: 0,
    });
  });
});

describe("qualifying sessions", () => {
  it("never counts partial or missed days and lets a passed miss break the streak", async () => {
    const user = "ach-partial";
    await createUser(user);
    const habit = await createHabit(user, "Partial habit", { effectiveFrom: "2026-12-20" });

    await writeLog(user, habit.id, "2026-12-26", 1);
    await writeLog(user, habit.id, "2026-12-27", 1);
    await writeLog(user, habit.id, "2026-12-28", 0.5);
    await writeLog(user, habit.id, "2026-12-29", 1);
    await writeLog(user, habit.id, "2026-12-30", 1);

    const summary = await summaryFor(user, habit.id);
    expect(summary.totalSessions).toBe(4);
    expect(summary.personalBest).toBe(2);
    expect(summary.currentStreak).toBe(2);
    expect(summary.nextMilestone?.code).toBe("first-mark");
    expect(summary.progress).toEqual({ current: 4, target: 5 });
    expect(await earnedCodes(user, habit.id)).toEqual([]);

    // A passed scheduled day with no log breaks the run.
    const missedUser = "ach-missed";
    await createUser(missedUser);
    const missedHabit = await createHabit(missedUser, "Missed habit", {
      effectiveFrom: "2026-12-20",
    });
    await writeLog(missedUser, missedHabit.id, "2026-12-26", 1);
    await writeLog(missedUser, missedHabit.id, "2026-12-27", 1);
    await writeLog(missedUser, missedHabit.id, "2026-12-29", 1);
    await writeLog(missedUser, missedHabit.id, "2026-12-30", 1);

    const missedSummary = await summaryFor(missedUser, missedHabit.id);
    expect(missedSummary.totalSessions).toBe(4);
    expect(missedSummary.personalBest).toBe(2);
    // Only the 29th and 30th form the current run: the unlogged 28th broke it.
    expect(missedSummary.currentStreak).toBe(2);
  });

  it("never counts unscheduled optional completions as sessions or breaks", async () => {
    const user = "ach-unscheduled";
    await createUser(user);
    const habit = await createHabit(user, "Interval habit", {
      cadence: "interval",
      intervalDays: 2,
      effectiveFrom: "2026-12-20",
      anchorDate: "2026-12-20",
    });

    // Scheduled: 12-20, 12-22, 12-24, 12-26, 12-28, 12-30.
    const scheduled = ["2026-12-20", "2026-12-22", "2026-12-24", "2026-12-26", "2026-12-28", "2026-12-30"];
    for (const date of scheduled) await writeLog(user, habit.id, date, 1);
    const before = await summaryFor(user, habit.id);
    expect(before.totalSessions).toBe(6);
    expect(before.currentStreak).toBe(6);
    expect(before.personalBest).toBe(6);

    // Optional completions on unscheduled days change nothing.
    for (const date of ["2026-12-21", "2026-12-23", "2026-12-25"]) {
      await writeLog(user, habit.id, date, 1);
    }
    const after = await summaryFor(user, habit.id);
    expect(after.totalSessions).toBe(6);
    expect(after.currentStreak).toBe(6);
    expect(after.personalBest).toBe(6);
    expect(await earnedCodes(user, habit.id)).toEqual(["first-mark"]);
  });

  it("never breaks a streak for a planned break or skip", async () => {
    const user = "ach-break";
    await createUser(user);
    const habit = await createHabit(user, "Break habit", { effectiveFrom: "2026-12-20" });

    for (const date of ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]) {
      await writeLog(user, habit.id, date, 1);
    }
    // Planned break and skip both remove a scheduled opportunity.
    await workspaceRepository.createException(user, habit.id, {
      startDate: "2026-12-25",
      endDate: "2026-12-25",
      kind: "planned_break",
    });
    await workspaceRepository.createException(user, habit.id, {
      startDate: "2026-12-27",
      endDate: "2026-12-27",
      kind: "skip",
    });
    for (const date of ["2026-12-26", "2026-12-28", "2026-12-29", "2026-12-30"]) {
      await writeLog(user, habit.id, date, 1);
    }

    const summary = await summaryFor(user, habit.id);
    expect(summary.totalSessions).toBe(9);
    expect(summary.currentStreak).toBe(9);
    expect(summary.personalBest).toBe(9);
    expect(await earnedCodes(user, habit.id)).toEqual(["first-mark"]);
  });

  it("requires every occurrence of a multi-occurrence habit for one session", async () => {
    const user = "ach-multi";
    await createUser(user);
    const habit = await createHabit(user, "Twice daily", {
      effectiveFrom: "2026-12-20",
      timesPerDay: 2,
    });

    for (const date of dateRange("2026-12-26", 5)) {
      await writeLog(user, habit.id, date, 1, { occurrence: 1 });
      await writeLog(user, habit.id, date, 1, { occurrence: 2 });
    }
    const complete = await summaryFor(user, habit.id);
    expect(complete.totalSessions).toBe(5);
    expect(complete.currentStreak).toBe(5);
    expect(await earnedCodes(user, habit.id)).toEqual(["first-mark"]);

    // Only the first occurrence on 12-25: not a session, and it breaks the run.
    await writeLog(user, habit.id, "2026-12-25", 1, { occurrence: 1 });
    const partial = await summaryFor(user, habit.id);
    expect(partial.totalSessions).toBe(5);
    expect(partial.currentStreak).toBe(5);
    expect(partial.personalBest).toBe(5);

    // Completing the second occurrence later turns it into a session.
    await writeLog(user, habit.id, "2026-12-25", 1, { occurrence: 2 });
    const finished = await summaryFor(user, habit.id);
    expect(finished.totalSessions).toBe(6);
    expect(finished.currentStreak).toBe(6);
  });

  it("ignores future dates, does not break early on an unlogged today, and breaks on a passed miss", async () => {
    const user = "ach-today";
    await createUser(user);
    const habit = await createHabit(user, "Today habit", { effectiveFrom: "2026-12-24" });
    await insertLogs(user, habit.id, [
      "2026-12-26",
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
    ]);

    // 12-30 is scheduled but unlogged: the streak must not break early.
    const unloggedToday = await summaryFor(user, habit.id, "2026-12-30");
    expect(unloggedToday.totalSessions).toBe(4);
    expect(unloggedToday.currentStreak).toBe(4);

    // Future dates never affect the current streak.
    const earlier = await summaryFor(user, habit.id, "2026-12-29");
    expect(earlier.currentStreak).toBe(4);

    // Once 12-30 has passed as a miss, the streak is broken.
    const afterMiss = await summaryFor(user, habit.id, "2026-12-31");
    expect(afterMiss.currentStreak).toBe(0);
    expect(afterMiss.personalBest).toBe(4);
    expect(afterMiss.totalSessions).toBe(4);
  });

  it("schedule changes cannot rewrite historical achievement eligibility", async () => {
    const user = "ach-schedule-edit";
    await createUser(user);
    const habit = await createHabit(user, "Schedule edit habit", { effectiveFrom: "2026-01-01" });

    // Write 4 complete logs on 4 consecutive past dates
    for (const date of ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]) {
      await writeLog(user, habit.id, date, 1);
    }

    // Assert the pre-edit summary
    const before = await summaryFor(user, habit.id);
    expect(before.totalSessions).toBe(4);

    // Edit the schedule - new schedule version starts 2026-12-28,
    // so past dates keep their original (daily) schedule version and
    // historical achievement eligibility must not be rewritten.
    await workspaceRepository.updateHabit(user, habit.id, {
      schedule: schedule({
        cadence: "interval",
        intervalDays: 7,
        effectiveFrom: "2026-12-28",
        anchorDate: "2026-12-28",
      }) as Parameters<typeof workspaceRepository.updateHabit>[2]["schedule"],
    });

    // Re-evaluate - historical sessions must NOT be rewritten
    const after = await summaryFor(user, habit.id);
    expect(after.totalSessions).toBe(4);
    expect(after.personalBest).toBe(4);
    expect(after.currentStreak).toBe(0);
    // No achievements earned yet since 4 < 5 threshold
    expect(await earnedCodes(user, habit.id)).toEqual([]);
  });

  it("never counts sessions before the launch date", async () => {
    const user = "ach-launch";
    await createUser(user);
    const habit = await createHabit(user, "Launch habit", { effectiveFrom: "2026-11-20" });
    await insertLogs(user, habit.id, dateRange("2026-11-20", 6));

    const beforeLaunch = await habitAchievementData({
      habitId: habit.id,
      logs: await loadLogs(user, habit.id),
      schedules: await loadSchedules(user, habit.id),
      exceptions: [],
      today: TODAY,
      launchDate: "2026-12-01",
    });
    expect(beforeLaunch.eligibleDates[0]).toBe("2026-12-01");
    expect(beforeLaunch.sessionDates).toEqual([]);
    expect(beforeLaunch.totalSessions).toBe(0);

    const afterLaunch = await habitAchievementData({
      habitId: habit.id,
      logs: await loadLogs(user, habit.id),
      schedules: await loadSchedules(user, habit.id),
      exceptions: [],
      today: TODAY,
      launchDate: "2026-11-22",
    });
    // 11-22 through 11-25 remain; the earlier two are before launch.
    expect(afterLaunch.sessionDates).toEqual([
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
    ]);
    expect(afterLaunch.totalSessions).toBe(4);

    // The repository honours the launch-date option too.
    const result = await evaluateHabitAchievements(db, user, habit.id, {
      today: TODAY,
      launchDate: "2026-12-01",
    });
    expect(result?.totalSessions).toBe(0);
    expect(await earnedCodes(user, habit.id)).toEqual([]);
  });
});

async function loadLogs(userId: string, habitId: string) {
  const rows = await db
    .select()
    .from(habitLogs)
    .where(and(eq(habitLogs.userId, userId), eq(habitLogs.habitId, habitId)));
  return rows.map<HabitLog>((row) => ({
    habitId: row.habitId,
    date: row.date,
    status: row.status as HabitLog["status"],
    updatedAt: row.updatedAt.toISOString(),
    occurrence: row.occurrence,
    source: row.source,
    note: row.note,
    value: row.value,
    unit: row.unit,
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    version: row.version,
  }));
}

async function loadSchedules(userId: string, habitId: string) {
  const bootstrap = await workspaceRepository.getBootstrap(userId);
  return bootstrap.schedules.filter((item) => item.habitId === habitId);
}

const DOMAIN_HABIT_ID = "domain-habit";

function domainSchedule(overrides: Partial<HabitSchedule> = {}): HabitSchedule {
  return {
    id: "domain-schedule",
    habitId: DOMAIN_HABIT_ID,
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

function domainLog(date: string, overrides: Partial<HabitLog> = {}): HabitLog {
  return {
    habitId: DOMAIN_HABIT_ID,
    date,
    status: 1,
    updatedAt: `${date}T00:00:00.000Z`,
    occurrence: 1,
    source: "manual",
    ...overrides,
  };
}

describe("launch date fail-safe and date boundaries", () => {
  it("fails safe in habitAchievementData when the launch date is unknown", () => {
    const schedules = [domainSchedule({ effectiveFrom: "2026-02-01" })];
    const logs = ["2026-02-01", "2026-02-02", "2026-02-03"].map((date) => domainLog(date));

    for (const launchDate of [null, undefined]) {
      const data = habitAchievementData({
        habitId: DOMAIN_HABIT_ID,
        schedules,
        exceptions: [],
        logs,
        today: "2026-02-10",
        launchDate,
      });
      expect(data.eligibleDates).toEqual([]);
      expect(data.sessionDates).toEqual([]);
      expect(data.totalSessions).toBe(0);
      expect(data.currentStreak).toBe(0);
      expect(data.personalBest).toBe(0);
      expect(data.nextMilestone?.code).toBe("first-mark");
      expect(data.nextMilestoneProgress).toEqual({ current: 0, target: 5 });
    }
  });

  it("never qualifies a complete scheduled day when the launch date is unknown", () => {
    const ctx = {
      habitId: DOMAIN_HABIT_ID,
      schedules: [domainSchedule({ effectiveFrom: "2026-02-01" })],
      exceptions: [],
      today: "2026-02-10",
      launchDate: null,
    };
    expect(
      isAchievementSessionEligible("2026-02-01", [domainLog("2026-02-01")], ctx)
    ).toBe(false);
    expect(
      isAchievementSessionEligible("2026-02-01", [domainLog("2026-02-01")], {
        ...ctx,
        launchDate: undefined,
      })
    ).toBe(false);
  });

  it("excludes days before launch, counts the launch date and the days after", () => {
    const schedules = [domainSchedule({ effectiveFrom: "2026-01-29" })];
    const logs = [
      "2026-01-30",
      "2026-01-31",
      "2026-02-01",
      "2026-02-02",
      "2026-02-03",
    ].map((date) => domainLog(date));
    const data = habitAchievementData({
      habitId: DOMAIN_HABIT_ID,
      schedules,
      exceptions: [],
      logs,
      today: "2026-02-03",
      launchDate: "2026-02-01",
    });
    expect(data.eligibleDates).toEqual(["2026-02-01", "2026-02-02", "2026-02-03"]);
    expect(data.sessionDates).toEqual(["2026-02-01", "2026-02-02", "2026-02-03"]);
    expect(data.totalSessions).toBe(3);
  });

  it("awards at the repository boundary only from the launch date onward", async () => {
    const user = "ach-launch-boundary";
    await createUser(user);
    const habit = await createHabit(user, "Boundary habit", { effectiveFrom: "2026-01-25" });
    await insertLogs(user, habit.id, [
      "2026-01-31",
      "2026-02-01",
      "2026-02-02",
      "2026-02-03",
      "2026-02-04",
      "2026-02-05",
    ]);

    const result = await evaluateHabitAchievements(db, user, habit.id, {
      today: "2026-02-10",
      launchDate: "2026-02-01",
    });
    // 02-01..02-05 is five sessions; 01-31 is before launch and never counts.
    expect(result?.totalSessions).toBe(5);
    expect(result?.awarded).toEqual([
      { code: "first-mark", threshold: 5, earnedDate: "2026-02-05", streakAtAward: 5 },
    ]);
  });

  it("records no new achievements when ACHIEVEMENTS_LAUNCH_DATE is unset", async () => {
    const user = "ach-env-unset";
    await createUser(user);
    const habit = await createHabit(user, "Unset launch habit", { effectiveFrom: "2026-12-26" });
    await insertLogs(user, habit.id, dateRange("2026-12-26", 5));

    const previous = process.env.ACHIEVEMENTS_LAUNCH_DATE;
    delete process.env.ACHIEVEMENTS_LAUNCH_DATE;
    try {
      const result = await evaluateHabitAchievements(db, user, habit.id, { today: TODAY });
      expect(result?.totalSessions).toBe(0);
      expect(result?.awarded).toEqual([]);
      expect(await earnedCodes(user, habit.id)).toEqual([]);

      const overview = await getAchievementsOverview(user, db, { today: TODAY });
      expect(overview.achievements).toEqual([]);
      expect(overview.habits.find((item) => item.habitId === habit.id)).toMatchObject({
        totalSessions: 0,
        currentStreak: 0,
        personalBest: 0,
        progress: { current: 0, target: 5 },
      });
    } finally {
      process.env.ACHIEVEMENTS_LAUNCH_DATE = previous ?? RULE_LAUNCH;
    }
  });

  it("treats invalid ACHIEVEMENTS_LAUNCH_DATE values as unknown", async () => {
    const user = "ach-env-invalid";
    await createUser(user);
    const habit = await createHabit(user, "Invalid launch habit", { effectiveFrom: "2026-12-26" });
    await insertLogs(user, habit.id, dateRange("2026-12-26", 5));

    const previous = process.env.ACHIEVEMENTS_LAUNCH_DATE;
    try {
      for (const invalid of ["not-a-date", "2026-13-99"]) {
        process.env.ACHIEVEMENTS_LAUNCH_DATE = invalid;
        const result = await evaluateHabitAchievements(db, user, habit.id, { today: TODAY });
        expect(result?.totalSessions).toBe(0);
        expect(result?.awarded).toEqual([]);
        expect(await earnedCodes(user, habit.id)).toEqual([]);
      }
    } finally {
      process.env.ACHIEVEMENTS_LAUNCH_DATE = previous ?? RULE_LAUNCH;
    }
  });

  it("maps fixed instants near midnight to the correct Kampala local date", () => {
    // Africa/Kampala is UTC+3 year-round: 20:59:59Z is 23:59:59 local Feb 1.
    expect(localDateForInstant("2026-02-01T20:59:59Z", "Africa/Kampala", 0)).toBe(
      "2026-02-01"
    );
    expect(localDateForInstant("2026-02-01T21:00:00Z", "Africa/Kampala", 0)).toBe(
      "2026-02-02"
    );

    const schedules = [
      domainSchedule({ timezone: "Africa/Kampala", effectiveFrom: "2026-02-01" }),
    ];
    const logs = ["2026-02-01", "2026-02-02"].map((date) => domainLog(date));

    const beforeMidnight = habitAchievementData({
      habitId: DOMAIN_HABIT_ID,
      schedules,
      exceptions: [],
      logs,
      today: localDateForInstant("2026-02-01T20:59:59Z", "Africa/Kampala", 0),
      launchDate: "2026-02-01",
    });
    // Feb 2 is still a future local day, so it cannot count yet.
    expect(beforeMidnight.eligibleDates).toEqual(["2026-02-01"]);
    expect(beforeMidnight.sessionDates).toEqual(["2026-02-01"]);

    const afterMidnight = habitAchievementData({
      habitId: DOMAIN_HABIT_ID,
      schedules,
      exceptions: [],
      logs,
      today: localDateForInstant("2026-02-01T21:00:00Z", "Africa/Kampala", 0),
      launchDate: "2026-02-01",
    });
    expect(afterMidnight.eligibleDates).toEqual(["2026-02-01", "2026-02-02"]);
    expect(afterMidnight.sessionDates).toEqual(["2026-02-01", "2026-02-02"]);
  });

  it("handles the local midnight boundary for session eligibility", () => {
    const schedules = [domainSchedule({ effectiveFrom: "2026-02-01" })];
    const logs = ["2026-02-01", "2026-02-02"].map((date) => domainLog(date));
    const ctx = {
      habitId: DOMAIN_HABIT_ID,
      schedules,
      exceptions: [],
      launchDate: "2026-02-01",
      today: "2026-02-01",
    };
    expect(isAchievementSessionEligible("2026-02-01", logs, ctx)).toBe(true);
    expect(isAchievementSessionEligible("2026-02-02", logs, ctx)).toBe(false);
  });
});

describe("permanence and idempotency", () => {
  it("keeps earned milestones after a completion is undone", async () => {
    const user = "ach-undo";
    await createUser(user);
    const habit = await createHabit(user, "Undo habit", { effectiveFrom: "2026-12-26" });

    for (const date of dateRange("2026-12-26", 5)) {
      await writeLog(user, habit.id, date, 1);
    }
    expect(await earnedCodes(user, habit.id)).toEqual(["first-mark"]);

    await workspaceRepository.deleteLog(user, {
      habitId: habit.id,
      date: "2026-12-30",
      occurrence: 1,
    });

    // The record survives even though the session no longer qualifies.
    expect(await earnedCodes(user, habit.id)).toEqual(["first-mark"]);
    const summary = await summaryFor(user, habit.id);
    expect(summary.totalSessions).toBe(4);
    expect(summary.earnedCodes).toEqual(["first-mark"]);
    // Progress restarts below the earned milestone rather than re-awarding it.
    expect(summary.nextMilestone?.code).toBe("first-mark");
    expect(summary.progress).toEqual({ current: 4, target: 5 });
  });

  it("never duplicates a milestone across repeated or concurrent evaluation", async () => {
    const user = "ach-idempotent";
    await createUser(user);
    const habit = await createHabit(user, "Idempotent habit", { effectiveFrom: "2026-12-26" });
    for (const date of dateRange("2026-12-26", 5)) {
      await writeLog(user, habit.id, date, 1);
    }

    expect(await syncUserAchievements(user, db, { today: TODAY })).toEqual([]);
    expect(await evaluateHabitsAchievements(db, user, [habit.id], { today: TODAY })).toEqual([]);
    await Promise.all([
      getAchievementsOverview(user, db, { today: TODAY }),
      getAchievementsOverview(user, db, { today: TODAY }),
    ]);

    const rows = await db
      .select()
      .from(userAchievements)
      .where(eq(userAchievements.userId, user));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      achievementCode: "first-mark",
      earnedDate: "2026-12-30",
    });
  });

  it("records a milestone at read time when the data already qualifies", async () => {
    const user = "ach-catchup";
    await createUser(user);
    const habit = await createHabit(user, "Catch-up habit", { effectiveFrom: "2026-12-26" });
    // Logs written without any mutation-time evaluation (for example legacy
    // rows, or a threshold reached purely because a scheduled day passed).
    await insertLogs(user, habit.id, dateRange("2026-12-26", 5));
    expect(await earnedCodes(user, habit.id)).toEqual([]);

    const overview = await getAchievementsOverview(user, db, { today: TODAY });
    expect(overview.achievements.map((record) => record.achievementCode)).toEqual(["first-mark"]);
    expect(overview.habits.find((item) => item.habitId === habit.id)).toMatchObject({
      currentStreak: 5,
      personalBest: 5,
      totalSessions: 5,
      earnedCodes: ["first-mark"],
    });

    // A second read is a no-op.
    const again = await getAchievementsOverview(user, db, { today: TODAY });
    expect(again.achievements).toHaveLength(1);
  });
});

describe("restore provenance", () => {
  it("records a restore baseline for every restored habit and excludes pre-restore dates", async () => {
    const donor = "ach-restore-donor";
    const target = "ach-restore-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Restored complete habit", {
      effectiveFrom: "2026-12-20",
    });
    const emptyHabit = await createHabit(donor, "Restored empty habit", {
      effectiveFrom: "2026-12-20",
    });
    for (const date of dateRange("2026-12-24", 6)) {
      await writeLog(donor, donorHabit.id, date, 1);
    }
    expect(await earnedCodes(donor, donorHabit.id)).toEqual(["first-mark"]);

    const backup = workspaceBackupSchema.parse(
      JSON.parse(JSON.stringify(await workspaceRepository.getWorkspaceBackup(donor)))
    );
    await workspaceRepository.restoreWorkspace(target, backup);

    // One baseline per backup habit, including the habit with no logs at all.
    const baselines = await db
      .select()
      .from(restoreBaseline)
      .where(eq(restoreBaseline.userId, target));
    expect(baselines).toHaveLength(2);
    const restoredHabits = await db.select().from(habits).where(eq(habits.userId, target));
    expect(baselines.map((row) => row.habitId).sort()).toEqual(
      restoredHabits.map((row) => row.id).sort()
    );
    expect(baselines.every((row) => row.restoredDate === restoreDateToday())).toBe(true);
    expect(baselines.every((row) => row.restoredAt instanceof Date)).toBe(true);
    expect(baselines.some((row) => row.habitId === emptyHabit.id)).toBe(false);

    // Restored history never counts toward sessions, streaks or milestones.
    const restoredHabit = restoredHabits.find((row) => row.name === "Restored complete habit")!;
    const restoredEmpty = restoredHabits.find((row) => row.name === "Restored empty habit")!;
    const restoreToday = restoreDateToday();
    const summary = await summaryFor(target, restoredHabit.id, restoreToday);
    expect(summary.totalSessions).toBe(0);
    expect(summary.currentStreak).toBe(0);
    expect(summary.personalBest).toBe(0);
    expect(await earnedCodes(target, restoredHabit.id)).toEqual([]);
    expect((await summaryFor(target, restoredEmpty.id, restoreToday)).totalSessions).toBe(0);

    // Editing a restored day to complete still never counts (restore history).
    await writeLog(target, restoredHabit.id, "2026-12-29", 1);
    expect((await summaryFor(target, restoredHabit.id, restoreToday)).totalSessions).toBe(0);

    // A new session on/after the restore date does count.
    await writeLog(target, restoredHabit.id, restoreToday, 1);
    const afterNewSession = await summaryFor(target, restoredHabit.id, restoreToday);
    expect(afterNewSession.totalSessions).toBe(1);
    expect(afterNewSession.currentStreak).toBe(1);

    const history = await db
      .select()
      .from(restoreHistory)
      .where(eq(restoreHistory.userId, target));
    expect(history).toHaveLength(6);
  });

  it("refreshes the baseline on a repeated restore instead of duplicating it", async () => {
    const donor = "ach-restore-again-donor";
    const target = "ach-restore-again-target";
    await createUser(donor);
    await createUser(target);
    await createHabit(donor, "Repeated restore habit", { effectiveFrom: "2026-12-20" });
    const backup = workspaceBackupSchema.parse(
      JSON.parse(JSON.stringify(await workspaceRepository.getWorkspaceBackup(donor)))
    );

    await workspaceRepository.restoreWorkspace(target, backup);
    await workspaceRepository.restoreWorkspace(target, backup);

    const baselines = await db
      .select()
      .from(restoreBaseline)
      .where(eq(restoreBaseline.userId, target));
    expect(baselines).toHaveLength(1);
    expect(baselines[0]?.restoredDate).toBe(restoreDateToday());
  });
});

describe("isolation and erasure", () => {
  it("scopes milestones and evaluation to the owning user", async () => {
    const userA = "ach-isolation-a";
    const userB = "ach-isolation-b";
    await createUser(userA);
    await createUser(userB);
    const habitA = await createHabit(userA, "Isolation A", { effectiveFrom: "2026-12-26" });
    const habitB = await createHabit(userB, "Isolation B", { effectiveFrom: "2026-12-26" });
    for (const date of dateRange("2026-12-26", 5)) {
      await writeLog(userA, habitA.id, date, 1);
    }

    // User B cannot evaluate or read user A's habit.
    expect(await evaluateHabitAchievements(db, userB, habitA.id, { today: TODAY })).toBeNull();
    const overviewB = await getAchievementsOverview(userB, db, { today: TODAY });
    expect(overviewB.achievements).toEqual([]);
    expect(overviewB.habits.map((item) => item.habitId)).toEqual([habitB.id]);
    expect(overviewB.habits[0]).toMatchObject({ totalSessions: 0, currentStreak: 0 });

    const overviewA = await getAchievementsOverview(userA, db, { today: TODAY });
    expect(overviewA.achievements.map((record) => record.achievementCode)).toEqual([
      "first-mark",
    ]);
    expect(overviewA.achievements.every((record) => record.userId === userA)).toBe(true);
    expect(overviewA.habits.map((item) => item.habitId)).toEqual([habitA.id]);
  });

  it("erases achievements and restore baselines on account deletion", async () => {
    const user = "ach-delete-user";
    await createUser(user);
    const habit = await createHabit(user, "Delete habit", { effectiveFrom: "2026-12-26" });
    for (const date of dateRange("2026-12-26", 5)) {
      await writeLog(user, habit.id, date, 1);
    }
    await db.insert(restoreBaseline).values({
      id: "ach-delete-baseline",
      userId: user,
      habitId: habit.id,
      restoredAt: new Date(),
      restoredDate: TODAY,
    });
    expect(await earnedCodes(user, habit.id)).toEqual(["first-mark"]);

    await workspaceRepository.deleteAccount(user, `${user}@example.test`);

    expect(
      await db.select().from(userAchievements).where(eq(userAchievements.userId, user))
    ).toHaveLength(0);
    expect(
      await db.select().from(restoreBaseline).where(eq(restoreBaseline.userId, user))
    ).toHaveLength(0);
  });
});

describe("achievements domain", () => {
  it("evaluates milestones purely from session dates and skips already earned codes", () => {
    const sessionDates = dateRange("2026-12-01", 12);
    const reaches = evaluateAchievements(
      { eligibleDates: sessionDates, sessionDates },
      ["first-mark"]
    );
    expect(reaches.map((reach) => reach.code)).toEqual(["building-rhythm"]);
    expect(reaches[0]).toMatchObject({ earnedDate: "2026-12-10", streakAtAward: 10 });
  });

  it("reports a streak that a missed eligible day interrupts", () => {
    const eligibleDates = dateRange("2026-12-01", 12);
    const sessionDates = eligibleDates.filter((date) => date !== "2026-12-04");
    const reaches = evaluateAchievements({ eligibleDates, sessionDates }, ["first-mark"]);
    // 11 sessions still reach Building Rhythm, but the run ending on the 10th
    // session is only the tail after the missed day.
    expect(reaches[0]).toMatchObject({
      code: "building-rhythm",
      earnedDate: "2026-12-11",
      streakAtAward: 7,
    });
  });
});
