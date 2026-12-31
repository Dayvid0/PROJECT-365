import { and, eq, inArray } from "drizzle-orm";
import { ulid } from "ulidx";
import {
  ACHIEVEMENT_DEFINITIONS,
  achievementDefinitionFor,
  achievementsLaunchDate,
  evaluateAchievements,
  habitAchievementData,
  type AchievementDefinition,
  type AchievementHabitSummary,
  type AchievementRecord,
  type AchievementsResponse,
  type EarnedAchievementNotice,
  type HabitAchievementData,
  type MilestoneReach,
} from "@/domain/achievements";

export type { EarnedAchievementNotice };
import { localDateForInstant } from "@/domain/schedule";
import type { HabitLog, HabitSchedule, HabitStatus, ScheduleException } from "@/domain/types";
import { db, type DbExecutor } from "@/server/db";
import {
  achievements,
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  restoreBaseline,
  restoreHistory,
  userAchievements,
  users,
  type AchievementRow,
  type HabitScheduleVersionRow,
  type ScheduleExceptionRow,
  type UserAchievementRow,
} from "@/server/db/schema";
import { findActiveRule } from "./resolve-repository";

/**
 * ETHOS Phase 2 achievement repository.
 *
 * Achievements are permanent per (user, habit identity, milestone) and never
 * write RESOLVE. Every write goes through `onConflictDoNothing` on the
 * (userId, habitId, achievementCode) unique key, so repeated evaluation,
 * concurrent requests, re-completions and repeated restores can never duplicate
 * a milestone row.
 *
 * Two triggers keep records in step with reality:
 * - mutation-time: `evaluateHabitAchievements` runs inside the same transaction
 *   as the habit-log write (via `applyResolveTransitions` call sites).
 * - read-time: `syncUserAchievements` recomputes every active habit before the
 *   achievements read, so a streak that advanced purely because a scheduled day
 *   passed is reflected without a new completion mutation.
 */

function toSchedule(row: HabitScheduleVersionRow): HabitSchedule {
  return {
    id: row.id,
    habitId: row.habitId,
    version: row.version,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    cadence: row.cadence,
    weekdays: row.weekdays ?? [],
    timesPerWeek: row.timesPerWeek,
    intervalDays: row.intervalDays,
    monthDay: row.monthDay,
    timesPerDay: row.timesPerDay,
    targetValue: row.targetValue,
    unit: row.unit,
    targetDurationSeconds: row.targetDurationSeconds,
    dayStartMinute: row.dayStartMinute,
    timezone: row.timezone,
    anchorDate: row.anchorDate,
    createdAt: row.createdAt.toISOString(),
  };
}

function toException(row: ScheduleExceptionRow): ScheduleException {
  return {
    id: row.id,
    habitId: row.habitId,
    startDate: row.startDate,
    endDate: row.endDate,
    kind: row.kind,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

function toLog(row: typeof habitLogs.$inferSelect): HabitLog {
  return {
    habitId: row.habitId,
    date: row.date,
    status: row.status as HabitStatus,
    updatedAt: row.updatedAt.toISOString(),
    occurrence: row.occurrence,
    value: row.value,
    unit: row.unit,
    note: row.note,
    source: row.source,
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    version: row.version,
  };
}

function toDefinition(row: AchievementRow): AchievementDefinition {
  return {
    code: row.code as AchievementDefinition["code"],
    name: row.name,
    description: row.description,
    threshold: row.threshold,
    icon: row.icon,
    sortOrder: row.sortOrder,
  };
}

/**
 * Milestone definitions, seeded idempotently. Falls back to the typed domain
 * constants when the table is empty so reads never depend on a seed step.
 */
export async function getAchievementDefinitions(
  executor: DbExecutor = db
): Promise<AchievementDefinition[]> {
  await ensureAchievementDefinitions(executor);
  const rows = await executor
    .select()
    .from(achievements)
    .where(eq(achievements.isActive, true))
    .orderBy(achievements.sortOrder, achievements.threshold);
  if (!rows.length) return [...ACHIEVEMENT_DEFINITIONS];
  return rows.map(toDefinition);
}

/** Idempotent seed of the five permanent milestones (code is unique). */
export async function ensureAchievementDefinitions(
  executor: DbExecutor = db
): Promise<void> {
  const now = new Date();
  await executor
    .insert(achievements)
    .values(
      ACHIEVEMENT_DEFINITIONS.map((definition) => ({
        id: `ach_${definition.code.replace(/-/g, "_")}`,
        code: definition.code,
        name: definition.name,
        description: definition.description,
        threshold: definition.threshold,
        icon: definition.icon,
        sortOrder: definition.sortOrder,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }))
    )
    .onConflictDoNothing({ target: achievements.code });
}

async function userTimezoneOf(executor: DbExecutor, userId: string): Promise<string> {
  const [row] = await executor
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.timezone ?? "UTC";
}

interface HabitAchievementContext {
  habit: { id: string; name: string; isActive: boolean };
  data: HabitAchievementData;
  earned: UserAchievementRow[];
}

/**
 * Loads one habit's authoritative achievement context: schedule versions,
 * exceptions, logs, restore history and any restore baseline, then computes the
 * qualifying sessions as of the user's local today.
 */
async function loadHabitContext(
  executor: DbExecutor,
  userId: string,
  habitId: string,
  options: { today?: string; launchDate?: string | null } = {}
): Promise<HabitAchievementContext | null> {
  const [habit] = await executor
    .select({ id: habits.id, name: habits.name, isActive: habits.isActive })
    .from(habits)
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
    .limit(1);
  if (!habit) return null;

  const timezone = await userTimezoneOf(executor, userId);
  const today = options.today ?? localDateForInstant(new Date(), timezone, 0);
  // Fail-safe: when ACHIEVEMENTS_LAUNCH_DATE is unset or invalid this resolves
  // to null and the domain treats the launch as unknown (no new awards). An
  // explicit `launchDate: null` from a caller also means "unknown" rather than
  // falling back to the environment.
  const launchDate =
    options.launchDate !== undefined ? options.launchDate : achievementsLaunchDate(process.env);

  const [scheduleRows, exceptionRows, logRows, restoredRows, baselineRows, earnedRows] =
    await Promise.all([
      executor
        .select()
        .from(habitScheduleVersions)
        .where(
          and(
            eq(habitScheduleVersions.userId, userId),
            eq(habitScheduleVersions.habitId, habitId)
          )
        ),
      executor
        .select()
        .from(habitScheduleExceptions)
        .where(
          and(
            eq(habitScheduleExceptions.userId, userId),
            eq(habitScheduleExceptions.habitId, habitId)
          )
        ),
      executor
        .select()
        .from(habitLogs)
        .where(and(eq(habitLogs.userId, userId), eq(habitLogs.habitId, habitId))),
      executor
        .select({ date: restoreHistory.date })
        .from(restoreHistory)
        .where(
          and(eq(restoreHistory.userId, userId), eq(restoreHistory.habitId, habitId))
        ),
      executor
        .select({ restoredDate: restoreBaseline.restoredDate })
        .from(restoreBaseline)
        .where(and(eq(restoreBaseline.userId, userId), eq(restoreBaseline.habitId, habitId)))
        .limit(1),
      executor
        .select()
        .from(userAchievements)
        .where(
          and(eq(userAchievements.userId, userId), eq(userAchievements.habitId, habitId))
        ),
    ]);

  const data = habitAchievementData({
    habitId,
    logs: logRows.map(toLog),
    schedules: scheduleRows.map(toSchedule),
    exceptions: exceptionRows.map(toException),
    restoredDates: restoredRows.map((row) => row.date),
    restoreBaselineDate: baselineRows[0]?.restoredDate ?? null,
    today,
    launchDate,
  });

  return { habit, data, earned: earnedRows };
}

/** Active RESOLVE rule version governing a local date, or null before launch. */
async function ruleVersionForDate(executor: DbExecutor, date: string): Promise<number | null> {
  // Reuses the RESOLVE rule lookup instead of a second rule engine.
  const rule = await findActiveRule(executor, date);
  return rule?.version ?? null;
}

/** Persists the newly reached milestones for one habit context. */
async function persistReaches(
  executor: DbExecutor,
  userId: string,
  context: HabitAchievementContext
): Promise<MilestoneReach[]> {
  // Eligibility requires an active habit: an archived habit keeps the
  // milestones it already earned but never records new ones.
  if (!context.habit.isActive) return [];
  const reaches = evaluateAchievements(
    context.data,
    context.earned.map((row) => row.achievementCode)
  );
  if (!reaches.length) return [];

  const now = new Date();
  for (const reach of reaches) {
    await executor
      .insert(userAchievements)
      .values({
        id: ulid(),
        userId,
        habitId: context.habit.id,
        achievementCode: reach.code,
        habitNameSnapshot: context.habit.name,
        earnedDate: reach.earnedDate,
        earnedAt: now,
        streakAtAward: reach.streakAtAward,
        ruleVersion: await ruleVersionForDate(executor, reach.earnedDate),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({
        target: [
          userAchievements.userId,
          userAchievements.habitId,
          userAchievements.achievementCode,
        ],
      });
  }
  return reaches;
}

export interface HabitAchievementSyncResult {
  habitId: string;
  totalSessions: number;
  currentStreak: number;
  personalBest: number;
  /** Milestones newly recorded by this evaluation. */
  awarded: MilestoneReach[];
}

/**
 * Recompute one habit's achievement data and record any newly reached
 * milestones. Safe to call on every mutation: rows are idempotent, and an
 * already-recorded milestone is never rewritten or removed (records are
 * permanent even if the underlying completions are later undone).
 */
export async function evaluateHabitAchievements(
  executor: DbExecutor,
  userId: string,
  habitId: string,
  options: { today?: string; launchDate?: string | null } = {}
): Promise<HabitAchievementSyncResult | null> {
  const context = await loadHabitContext(executor, userId, habitId, options);
  if (!context) return null;
  const awarded = await persistReaches(executor, userId, context);
  return {
    habitId,
    totalSessions: context.data.totalSessions,
    currentStreak: context.data.currentStreak,
    personalBest: context.data.personalBest,
    awarded,
  };
}

/**
 * Read-time catch-up: recompute every habit for a user (active habits first, and
 * archived habits only when they already hold a record so nothing is rewritten).
 * Used by the achievements read so a streak advanced purely by time passing is
 * reflected without a new completion mutation.
 */
export async function syncUserAchievements(
  userId: string,
  executor: DbExecutor = db,
  options: { today?: string; launchDate?: string | null } = {}
): Promise<MilestoneReach[]> {
  const rows = await executor
    .select({ id: habits.id })
    .from(habits)
    .where(and(eq(habits.userId, userId), eq(habits.isActive, true)));
  const awarded: MilestoneReach[] = [];
  for (const row of rows) {
    const result = await evaluateHabitAchievements(executor, userId, row.id, options);
    if (result) awarded.push(...result.awarded);
  }
  return awarded;
}

export type UserAchievementRecord = AchievementRecord;

export async function listUserAchievements(
  userId: string,
  executor: DbExecutor = db
): Promise<UserAchievementRecord[]> {
  const rows = await executor
    .select()
    .from(userAchievements)
    .where(eq(userAchievements.userId, userId))
    .orderBy(userAchievements.earnedDate, userAchievements.id);
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    habitId: row.habitId,
    achievementCode: row.achievementCode,
    habitNameSnapshot: row.habitNameSnapshot,
    earnedDate: row.earnedDate,
    earnedAt: row.earnedAt.toISOString(),
    streakAtAward: row.streakAtAward,
    ruleVersion: row.ruleVersion,
  }));
}

export type HabitAchievementSummary = AchievementHabitSummary;

/**
 * Per-habit streak and progress summaries for the active habits of a user.
 * Runs the same catch-up sync first so the numbers and the recorded milestones
 * always describe the same evaluation.
 */
export async function getHabitAchievementSummaries(
  userId: string,
  executor: DbExecutor = db,
  options: { today?: string; launchDate?: string | null } = {}
): Promise<HabitAchievementSummary[]> {
  await syncUserAchievements(userId, executor, options);
  const activeHabits = await executor
    .select({ id: habits.id, name: habits.name })
    .from(habits)
    .where(and(eq(habits.userId, userId), eq(habits.isActive, true)))
    .orderBy(habits.position, habits.createdAt);
  if (!activeHabits.length) return [];

  const earnedRows = await executor
    .select({
      habitId: userAchievements.habitId,
      achievementCode: userAchievements.achievementCode,
    })
    .from(userAchievements)
    .where(
      and(
        eq(userAchievements.userId, userId),
        inArray(
          userAchievements.habitId,
          activeHabits.map((habit) => habit.id)
        )
      )
    );
  const earnedByHabit = new Map<string, string[]>();
  for (const row of earnedRows) {
    earnedByHabit.set(row.habitId, [
      ...(earnedByHabit.get(row.habitId) ?? []),
      row.achievementCode,
    ]);
  }

  const summaries: HabitAchievementSummary[] = [];
  for (const habit of activeHabits) {
    const context = await loadHabitContext(executor, userId, habit.id, options);
    if (!context) continue;
    summaries.push({
      habitId: habit.id,
      habitName: habit.name,
      currentStreak: context.data.currentStreak,
      personalBest: context.data.personalBest,
      totalSessions: context.data.totalSessions,
      nextMilestone: context.data.nextMilestone,
      progress: context.data.nextMilestoneProgress,
      earnedCodes: earnedByHabit.get(habit.id) ?? [],
    });
  }
  return summaries;
}

export type AchievementsOverview = AchievementsResponse;

/**
 * Full achievements read for the rewards page: definitions, per-habit streak
 * summaries and every earned milestone record. Any milestone reached by data
 * already stored is recorded (idempotent catch-up) before the read.
 */
export async function getAchievementsOverview(
  userId: string,
  executor: DbExecutor = db,
  options: { today?: string; launchDate?: string | null } = {}
): Promise<AchievementsOverview> {
  const definitions = await getAchievementDefinitions(executor);
  const habitSummaries = await getHabitAchievementSummaries(userId, executor, options);
  const records = await listUserAchievements(userId, executor);
  return { definitions, habits: habitSummaries, achievements: records };
}

/**
 * Mutation-time trigger: recompute every touched habit and return the
 * milestones newly recorded. Callers run this inside the same transaction as
 * the habit-log write so an achievement and its qualifying session commit (or
 * roll back) together.
 */
export async function evaluateHabitsAchievements(
  executor: DbExecutor,
  userId: string,
  habitIds: readonly string[],
  options: { today?: string; launchDate?: string | null } = {}
): Promise<EarnedAchievementNotice[]> {
  const notices: EarnedAchievementNotice[] = [];
  for (const habitId of [...new Set(habitIds)]) {
    const context = await loadHabitContext(executor, userId, habitId, options);
    if (!context) continue;
    const awarded = await persistReaches(executor, userId, context);
    for (const reach of awarded) {
      notices.push({
        habitId,
        habitName: context.habit.name,
        code: reach.code,
        name: achievementDefinitionFor(reach.code)?.name ?? reach.code,
        earnedDate: reach.earnedDate,
      });
    }
  }
  return notices;
}

export const achievementRepository = {
  ensureAchievementDefinitions,
  getAchievementDefinitions,
  evaluateHabitAchievements,
  evaluateHabitsAchievements,
  syncUserAchievements,
  listUserAchievements,
  getHabitAchievementSummaries,
  getAchievementsOverview,
};
