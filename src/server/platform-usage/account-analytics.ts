/**
 * Platform-owner account analytics loaders (read-only; no schema changes).
 *
 * Migration dependencies:
 * - 0037_resolve_foundation → `resolve_transactions` (Resolve & achievements
 *   section and the account profile rewards block).
 * - 0038_restore_history → `restore_history` (valid check-in provenance for the
 *   activation funnel, signup cohorts, follow-through and the account profile).
 * - 0039_restore_achievements → `user_achievements` (achievement counts and the
 *   account profile achievement list).
 *
 * A section whose tables are empty still renders zeros; if a required table is
 * missing the dependent loader catches the query error and returns
 * `{ state: "unavailable" }` instead of failing the dashboard.
 */
import { and, desc, eq, gte, isNotNull, lt, lte } from "drizzle-orm";
import type { UsageWindow } from "@/domain/platform-analytics";
import { utcDay } from "@/domain/platform-analytics";
import {
  buildActivationFunnel,
  buildSignupCohorts,
  cohortWeekKey,
  firstCompleteLocalDate,
  firstObservedValidCheckInDate,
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
  type ActivationFunnel,
  type FunnelAccount,
  type HabitFollowThroughSummary,
  type RewardsSummary,
  type SignupCohort,
} from "@/domain/account-analytics";
import { achievementDefinitionFor } from "@/domain/achievements";
import { addDays, daysBetween, localDateForInstant } from "@/domain/schedule";
import type { HabitLog, HabitSchedule, ScheduleException } from "@/domain/types";
import {
  db,
  focusSessions,
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  readingSessions,
  resolveTransactions,
  restoreHistory,
  tasks,
  userAchievements,
  userPreferences,
  users,
} from "@/server/db";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { decodeAccountRef } from "./account-ref";

export type SectionResult<T> = { state: "unavailable" } | { state: "ready"; data: T };

export type ReturnMilestoneStatus = "not_started" | "in_progress" | "returned" | "not_returned";

export interface AccountReturnMilestone {
  status: ReturnMilestoneStatus;
  day: string | null;
}

export interface AccountAchievementItem {
  code: string;
  name: string;
  earnedDate: string;
  habitName: string;
  streak: number;
}

export interface AccountProfile {
  name: string;
  createdAt: string;
  timezone: string;
  signupWeek: string;
  firstHabitOn: string | null;
  firstValidCheckInOn: string | null;
  return7: AccountReturnMilestone;
  return30: AccountReturnMilestone;
  followThrough: HabitFollowThroughSummary;
  rewards: RewardsSummary;
  achievements: AccountAchievementItem[];
}

export type AccountProfileResult =
  | { state: "missing" }
  | { state: "unavailable" }
  | { state: "ready"; data: AccountProfile };

type ScheduleSelect = Pick<
  typeof habitScheduleVersions.$inferSelect,
  | "id"
  | "habitId"
  | "version"
  | "effectiveFrom"
  | "effectiveTo"
  | "cadence"
  | "weekdays"
  | "timesPerWeek"
  | "intervalDays"
  | "monthDay"
  | "timesPerDay"
  | "dayStartMinute"
  | "timezone"
  | "anchorDate"
  | "createdAt"
>;

type ExceptionSelect = Pick<
  typeof habitScheduleExceptions.$inferSelect,
  | "id"
  | "habitId"
  | "startDate"
  | "endDate"
  | "kind"
  | "reason"
  | "createdAt"
>;

type LogSelect = Pick<
  typeof habitLogs.$inferSelect,
  | "habitId"
  | "date"
  | "status"
  | "occurrence"
  | "source"
  | "isSkip"
  | "plannedBreak"
  | "updatedAt"
>;

export interface HabitBase {
  id: string;
  userId: string;
  name: string;
  isActive: boolean;
  createdAt: Date;
}

interface UserBase {
  id: string;
  timezone: string;
  createdAt: Date;
}

interface HabitData {
  schedulesByHabit: Map<string, HabitSchedule[]>;
  exceptionsByHabit: Map<string, ScheduleException[]>;
  logsByHabit: Map<string, AccountHabitLog[]>;
  restoredByHabit: Map<string, Set<string>>;
}

interface AnalyticsBase extends HabitData {
  users: UserBase[];
  weekStartsOnByUser: Map<string, number>;
  habitsByUser: Map<string, HabitBase[]>;
  tasksByUser: Map<string, Date[]>;
  focusByUser: Map<string, Date[]>;
  readingByUser: Map<string, string[]>;
}

const userSelection = {
  id: users.id,
  timezone: users.timezone,
  createdAt: users.createdAt,
};

export const habitSelection = {
  id: habits.id,
  userId: habits.userId,
  name: habits.name,
  isActive: habits.isActive,
  createdAt: habits.createdAt,
};

export const scheduleSelection = {
  id: habitScheduleVersions.id,
  userId: habitScheduleVersions.userId,
  habitId: habitScheduleVersions.habitId,
  version: habitScheduleVersions.version,
  effectiveFrom: habitScheduleVersions.effectiveFrom,
  effectiveTo: habitScheduleVersions.effectiveTo,
  cadence: habitScheduleVersions.cadence,
  weekdays: habitScheduleVersions.weekdays,
  timesPerWeek: habitScheduleVersions.timesPerWeek,
  intervalDays: habitScheduleVersions.intervalDays,
  monthDay: habitScheduleVersions.monthDay,
  timesPerDay: habitScheduleVersions.timesPerDay,
  dayStartMinute: habitScheduleVersions.dayStartMinute,
  timezone: habitScheduleVersions.timezone,
  anchorDate: habitScheduleVersions.anchorDate,
  createdAt: habitScheduleVersions.createdAt,
};

export const exceptionSelection = {
  id: habitScheduleExceptions.id,
  userId: habitScheduleExceptions.userId,
  habitId: habitScheduleExceptions.habitId,
  startDate: habitScheduleExceptions.startDate,
  endDate: habitScheduleExceptions.endDate,
  kind: habitScheduleExceptions.kind,
  reason: habitScheduleExceptions.reason,
  createdAt: habitScheduleExceptions.createdAt,
};

export const logSelection = {
  userId: habitLogs.userId,
  habitId: habitLogs.habitId,
  date: habitLogs.date,
  status: habitLogs.status,
  occurrence: habitLogs.occurrence,
  source: habitLogs.source,
  isSkip: habitLogs.isSkip,
  plannedBreak: habitLogs.plannedBreak,
  updatedAt: habitLogs.updatedAt,
};

function toSchedule(row: ScheduleSelect): HabitSchedule {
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
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
    dayStartMinute: row.dayStartMinute,
    timezone: row.timezone,
    anchorDate: row.anchorDate,
    createdAt: row.createdAt.toISOString(),
  };
}

function toException(row: ExceptionSelect): ScheduleException {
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

function toAccountLog(row: LogSelect): AccountHabitLog {
  return {
    habitId: row.habitId,
    date: row.date,
    status: row.status as HabitLog["status"],
    updatedAt: row.updatedAt.toISOString(),
    occurrence: row.occurrence,
    source: row.source,
    isSkip: row.isSkip,
    plannedBreak: row.plannedBreak,
  };
}

export function pushItem<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function groupHabitData(
  scheduleRows: readonly ScheduleSelect[],
  exceptionRows: readonly ExceptionSelect[],
  logRows: readonly LogSelect[],
  restoreRows: readonly { habitId: string; date: string }[]
): HabitData {
  const schedulesByHabit = new Map<string, HabitSchedule[]>();
  for (const row of scheduleRows) pushItem(schedulesByHabit, row.habitId, toSchedule(row));

  const exceptionsByHabit = new Map<string, ScheduleException[]>();
  for (const row of exceptionRows) pushItem(exceptionsByHabit, row.habitId, toException(row));

  const logsByHabit = new Map<string, AccountHabitLog[]>();
  for (const row of logRows) pushItem(logsByHabit, row.habitId, toAccountLog(row));

  const restoredByHabit = new Map<string, Set<string>>();
  for (const row of restoreRows) {
    let set = restoredByHabit.get(row.habitId);
    if (!set) {
      set = new Set();
      restoredByHabit.set(row.habitId, set);
    }
    set.add(row.date);
  }

  return { schedulesByHabit, exceptionsByHabit, logsByHabit, restoredByHabit };
}

/** Validate a stored timezone once; an invalid value falls back to UTC for that account only. */
export function resolveTimezone(timezone: string | null | undefined): string {
  const value = timezone?.trim() || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return value;
  } catch {
    return "UTC";
  }
}

/** One read of the columns account analytics needs (no per-account queries). */
async function loadAnalyticsBase(): Promise<AnalyticsBase> {
  const [
    userRows,
    prefRows,
    habitRows,
    scheduleRows,
    exceptionRows,
    logRows,
    restoreRows,
    taskRows,
    focusRows,
    readingRows,
  ] = await db.batch([
    db.select(userSelection).from(users),
    db
      .select({ userId: userPreferences.userId, weekStartsOn: userPreferences.weekStartsOn })
      .from(userPreferences),
    db.select(habitSelection).from(habits),
    db.select(scheduleSelection).from(habitScheduleVersions),
    db.select(exceptionSelection).from(habitScheduleExceptions),
    db.select(logSelection).from(habitLogs),
    db
      .select({
        userId: restoreHistory.userId,
        habitId: restoreHistory.habitId,
        date: restoreHistory.date,
      })
      .from(restoreHistory),
    db
      .select({ userId: tasks.userId, completedAt: tasks.completedAt })
      .from(tasks)
      .where(and(eq(tasks.status, "completed"), isNotNull(tasks.completedAt))),
    db
      .select({ userId: focusSessions.userId, startedAt: focusSessions.startedAt })
      .from(focusSessions)
      .where(and(eq(focusSessions.status, "completed"), eq(focusSessions.kind, "focus"))),
    db.select({ userId: readingSessions.userId, date: readingSessions.date }).from(readingSessions),
  ]);

  const weekStartsOnByUser = new Map<string, number>();
  for (const row of prefRows) weekStartsOnByUser.set(row.userId, row.weekStartsOn);

  const habitsByUser = new Map<string, HabitBase[]>();
  for (const row of habitRows) pushItem(habitsByUser, row.userId, row);

  const tasksByUser = new Map<string, Date[]>();
  for (const row of taskRows) {
    if (row.completedAt) pushItem(tasksByUser, row.userId, row.completedAt);
  }
  const focusByUser = new Map<string, Date[]>();
  for (const row of focusRows) pushItem(focusByUser, row.userId, row.startedAt);
  const readingByUser = new Map<string, string[]>();
  for (const row of readingRows) pushItem(readingByUser, row.userId, row.date);

  return {
    users: userRows,
    weekStartsOnByUser,
    habitsByUser,
    tasksByUser,
    focusByUser,
    readingByUser,
    ...groupHabitData(scheduleRows, exceptionRows, logRows, restoreRows),
  };
}

/** Range-limited variant for follow-through: logs/restores bounded in SQL. */
async function loadFollowThroughBase(
  logFrom: string,
  logTo: string
): Promise<Omit<AnalyticsBase, "tasksByUser" | "focusByUser" | "readingByUser">> {
  const [userRows, prefRows, habitRows, scheduleRows, exceptionRows, logRows, restoreRows] =
    await db.batch([
      db.select(userSelection).from(users),
      db
        .select({ userId: userPreferences.userId, weekStartsOn: userPreferences.weekStartsOn })
        .from(userPreferences),
      db.select(habitSelection).from(habits),
      db.select(scheduleSelection).from(habitScheduleVersions),
      db.select(exceptionSelection).from(habitScheduleExceptions),
      db
        .select(logSelection)
        .from(habitLogs)
        .where(and(gte(habitLogs.date, logFrom), lte(habitLogs.date, logTo))),
      db
        .select({
          userId: restoreHistory.userId,
          habitId: restoreHistory.habitId,
          date: restoreHistory.date,
        })
        .from(restoreHistory)
        .where(and(gte(restoreHistory.date, logFrom), lte(restoreHistory.date, logTo))),
    ]);

  const weekStartsOnByUser = new Map<string, number>();
  for (const row of prefRows) weekStartsOnByUser.set(row.userId, row.weekStartsOn);

  const habitsByUser = new Map<string, HabitBase[]>();
  for (const row of habitRows) pushItem(habitsByUser, row.userId, row);

  return {
    users: userRows,
    weekStartsOnByUser,
    habitsByUser,
    ...groupHabitData(scheduleRows, exceptionRows, logRows, restoreRows),
  };
}

export function validDatesForHabits(
  userHabits: readonly HabitBase[],
  data: HabitData,
  throughLocal?: string
): Set<string> {
  const valid = new Set<string>();
  for (const habit of userHabits) {
    const dates = validCheckInDates({
      habitId: habit.id,
      logs: data.logsByHabit.get(habit.id) ?? [],
      schedules: data.schedulesByHabit.get(habit.id) ?? [],
      exceptions: data.exceptionsByHabit.get(habit.id) ?? [],
      restoredDates: data.restoredByHabit.get(habit.id),
    });
    for (const date of dates) {
      if (throughLocal === undefined || date <= throughLocal) valid.add(date);
    }
  }
  return valid;
}

function buildFunnelAccounts(base: AnalyticsBase, throughMs: number): FunnelAccount[] {
  const accounts: FunnelAccount[] = [];
  for (const user of base.users) {
    const timezone = resolveTimezone(user.timezone);
    const throughLocal = localDateForInstant(new Date(throughMs - 1), timezone);
    const userHabits = base.habitsByUser.get(user.id) ?? [];

    const habitTimes = userHabits
      .map((habit) => habit.createdAt.getTime())
      .filter((time) => time < throughMs);
    const firstHabitAt = habitTimes.length > 0 ? new Date(Math.min(...habitTimes)) : null;

    const validDates = validDatesForHabits(userHabits, base, throughLocal);
    const firstValidCheckInDate = firstObservedValidCheckInDate({
      validDates,
      timezone,
      firstHabitAt,
      through: new Date(throughMs),
    });

    const meaningful = meaningfulActivityDates({
      validCheckInDates: validDates,
      timezone,
      completedTaskAt: base.tasksByUser.get(user.id) ?? [],
      completedFocusAt: base.focusByUser.get(user.id) ?? [],
      readingDates: base.readingByUser.get(user.id) ?? [],
    });
    const meaningfulDates = new Set<string>();
    for (const date of meaningful) {
      if (date <= throughLocal) meaningfulDates.add(date);
    }

    accounts.push({
      userId: user.id,
      timezone,
      createdAt: user.createdAt,
      firstHabitAt,
      firstValidCheckInDate,
      meaningfulDates,
      signupWeek: utcWeekStart(user.createdAt),
    });
  }
  return accounts;
}

export interface AccountActivationReport {
  activationFunnel: SectionResult<ActivationFunnel>;
  signupCohorts: SectionResult<SignupCohort[]>;
}

/**
 * One shared read of the account dataset for the funnel and cohort sections.
 * Both sections are cumulative through the window end, so they reuse a single
 * `AnalyticsBase` instead of scanning the tables twice per request.
 */
export async function loadFunnelAndCohorts(
  window: UsageWindow,
  cohortWeek?: string | null
): Promise<AccountActivationReport> {
  await requirePlatformOwner();
  const cohort = cohortWeekKey(cohortWeek);
  const through = new Date(window.end);

  let base: AnalyticsBase;
  let accounts: FunnelAccount[];
  try {
    base = await loadAnalyticsBase();
    accounts = buildFunnelAccounts(base, through.getTime());
  } catch {
    console.warn("[owner] Activation funnel unavailable");
    console.warn("[owner] Signup cohorts unavailable");
    return {
      activationFunnel: { state: "unavailable" },
      signupCohorts: { state: "unavailable" },
    };
  }

  let activationFunnel: SectionResult<ActivationFunnel>;
  try {
    activationFunnel = {
      state: "ready",
      data: buildActivationFunnel({ accounts, through, cohortWeek: cohort }),
    };
  } catch {
    console.warn("[owner] Activation funnel unavailable");
    activationFunnel = { state: "unavailable" };
  }

  let signupCohorts: SectionResult<SignupCohort[]>;
  try {
    signupCohorts = { state: "ready", data: buildSignupCohorts({ accounts, through }) };
  } catch {
    console.warn("[owner] Signup cohorts unavailable");
    signupCohorts = { state: "unavailable" };
  }

  return { activationFunnel, signupCohorts };
}

export async function loadActivationFunnel(
  window: UsageWindow,
  cohortWeek?: string | null
): Promise<SectionResult<ActivationFunnel>> {
  return (await loadFunnelAndCohorts(window, cohortWeek)).activationFunnel;
}

export async function loadSignupCohorts(
  window: UsageWindow
): Promise<SectionResult<SignupCohort[]>> {
  return (await loadFunnelAndCohorts(window)).signupCohorts;
}

export async function loadHabitFollowThrough(
  window: UsageWindow
): Promise<SectionResult<HabitFollowThroughSummary>> {
  await requirePlatformOwner();
  const logFrom = addDays(utcDay(window.start), -1);
  // +2 days: a UTC+14 account's local date can be two dates ahead of the UTC window day.
  const logTo = addDays(utcDay(window.lastDay), 2);
  try {
    const base = await loadFollowThroughBase(logFrom, logTo);
    const parts: HabitFollowThroughSummary[] = [];
    for (const user of base.users) {
      const timezone = resolveTimezone(user.timezone);
      const startLocal = firstCompleteLocalDate(new Date(window.start), timezone);
      const lastCompleteLocal = lastCompleteLocalDate(new Date(window.end), timezone);
      const incompleteLocalDate = partialObservedLocalDate(new Date(window.end), timezone);
      const endDate = incompleteLocalDate ?? lastCompleteLocal;
      if (endDate < startLocal) continue;
      const weekStartsOn = base.weekStartsOnByUser.get(user.id) === 0 ? 0 : 1;
      const userHabits = base.habitsByUser.get(user.id) ?? [];
      const inputs = userHabits.map((habit) => ({
        habitId: habit.id,
        habitName: habit.name,
        isActive: habit.isActive,
        schedules: base.schedulesByHabit.get(habit.id) ?? [],
        exceptions: base.exceptionsByHabit.get(habit.id) ?? [],
        logs: base.logsByHabit.get(habit.id) ?? [],
        restoredDates: base.restoredByHabit.get(habit.id),
      }));
      parts.push(
        summarizeFollowThrough({
          habits: inputs,
          startDate: startLocal,
          endDate,
          incompleteLocalDate,
          weekStartsOn,
        })
      );
    }
    return { state: "ready", data: mergeFollowThrough(parts) };
  } catch {
    console.warn("[owner] Habit follow-through unavailable");
    return { state: "unavailable" };
  }
}

export async function loadResolveRewards(
  window: UsageWindow
): Promise<SectionResult<RewardsSummary>> {
  await requirePlatformOwner();
  const start = new Date(window.start);
  const end = new Date(window.end);
  try {
    const [transactionRows, achievementRows] = await db.batch([
      db
        .select({
          kind: resolveTransactions.kind,
          source: resolveTransactions.source,
          amountResolve: resolveTransactions.amountResolve,
          createdAt: resolveTransactions.createdAt,
        })
        .from(resolveTransactions)
        .where(
          and(
            gte(resolveTransactions.createdAt, start),
            lt(resolveTransactions.createdAt, end)
          )
        ),
      db
        .select({
          achievementCode: userAchievements.achievementCode,
          earnedAt: userAchievements.earnedAt,
        })
        .from(userAchievements)
        .where(and(gte(userAchievements.earnedAt, start), lt(userAchievements.earnedAt, end))),
    ]);

    return {
      state: "ready",
      data: summarizeRewards({
        transactions: transactionRows.map((row) => ({
          kind: row.kind,
          source: row.source,
          amount: row.amountResolve,
          day: utcDay(row.createdAt.getTime()),
        })),
        achievements: achievementRows.map((row) => ({
          code: row.achievementCode,
          day: utcDay(row.earnedAt.getTime()),
        })),
        startDay: utcDay(window.start),
        endDay: utcDay(window.lastDay),
      }),
    };
  } catch {
    console.warn("[owner] Resolve rewards unavailable");
    return { state: "unavailable" };
  }
}

export async function loadOwnerAccountProfile(
  accountRef: string
): Promise<AccountProfileResult> {
  await requirePlatformOwner();
  const userId = decodeAccountRef(accountRef);
  if (!userId) return { state: "missing" };

  try {
    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        timezone: users.timezone,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) return { state: "missing" };

    const [
      habitRows,
      scheduleRows,
      exceptionRows,
      logRows,
      restoreRows,
      taskRows,
      focusRows,
      readingRows,
      prefRows,
      transactionRows,
      achievementRows,
    ] = await db.batch([
      db.select(habitSelection).from(habits).where(eq(habits.userId, userId)),
      db
        .select(scheduleSelection)
        .from(habitScheduleVersions)
        .where(eq(habitScheduleVersions.userId, userId)),
      db
        .select(exceptionSelection)
        .from(habitScheduleExceptions)
        .where(eq(habitScheduleExceptions.userId, userId)),
      db.select(logSelection).from(habitLogs).where(eq(habitLogs.userId, userId)),
      db
        .select({
          userId: restoreHistory.userId,
          habitId: restoreHistory.habitId,
          date: restoreHistory.date,
        })
        .from(restoreHistory)
        .where(eq(restoreHistory.userId, userId)),
      db
        .select({ userId: tasks.userId, completedAt: tasks.completedAt })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.status, "completed"),
            isNotNull(tasks.completedAt)
          )
        ),
      db
        .select({ userId: focusSessions.userId, startedAt: focusSessions.startedAt })
        .from(focusSessions)
        .where(
          and(
            eq(focusSessions.userId, userId),
            eq(focusSessions.status, "completed"),
            eq(focusSessions.kind, "focus")
          )
        ),
      db
        .select({ userId: readingSessions.userId, date: readingSessions.date })
        .from(readingSessions)
        .where(eq(readingSessions.userId, userId)),
      db
        .select({ weekStartsOn: userPreferences.weekStartsOn })
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .limit(1),
      db
        .select({
          kind: resolveTransactions.kind,
          source: resolveTransactions.source,
          amountResolve: resolveTransactions.amountResolve,
          createdAt: resolveTransactions.createdAt,
        })
        .from(resolveTransactions)
        .where(eq(resolveTransactions.userId, userId)),
      db
        .select({
          achievementCode: userAchievements.achievementCode,
          habitNameSnapshot: userAchievements.habitNameSnapshot,
          earnedDate: userAchievements.earnedDate,
          earnedAt: userAchievements.earnedAt,
          streakAtAward: userAchievements.streakAtAward,
        })
        .from(userAchievements)
        .where(eq(userAchievements.userId, userId))
        .orderBy(desc(userAchievements.earnedAt)),
    ]);

    const timezone = resolveTimezone(user.timezone);
    const now = new Date();
    const throughMs = now.getTime();
    const throughLocal = localDateForInstant(new Date(throughMs - 1), timezone);
    const lastCompleteLocal = lastCompleteLocalDate(now, timezone);
    const habitData = groupHabitData(scheduleRows, exceptionRows, logRows, restoreRows);

    const firstHabitAtMs =
      habitRows.length > 0
        ? Math.min(...habitRows.map((habit) => habit.createdAt.getTime()))
        : null;
    const firstHabitOn =
      firstHabitAtMs === null ? null : localDateForInstant(new Date(firstHabitAtMs), timezone);

    const validDates = validDatesForHabits(habitRows, habitData, throughLocal);
    const firstValidCheckInOn = firstObservedValidCheckInDate({
      validDates,
      timezone,
      firstHabitAt: firstHabitAtMs === null ? null : new Date(firstHabitAtMs),
      through: new Date(throughMs),
    });

    const meaningful = meaningfulActivityDates({
      validCheckInDates: validDates,
      timezone,
      completedTaskAt: taskRows
        .map((row) => row.completedAt)
        .filter((value): value is Date => value != null),
      completedFocusAt: focusRows.map((row) => row.startedAt),
      readingDates: readingRows.map((row) => row.date),
    });
    const meaningfulDates = new Set<string>();
    for (const date of meaningful) {
      if (date <= throughLocal) meaningfulDates.add(date);
    }

    const returnMilestone = (days: number): AccountReturnMilestone => {
      if (!firstValidCheckInOn) return { status: "not_started", day: null };
      const targetDay = addDays(firstValidCheckInOn, days);
      const elapsed = daysBetween(firstValidCheckInOn, lastCompleteLocal);
      if (elapsed < days) return { status: "in_progress", day: targetDay };
      let returned = false;
      for (const date of meaningfulDates) {
        if (date > firstValidCheckInOn && date <= targetDay) {
          returned = true;
          break;
        }
      }
      return { status: returned ? "returned" : "not_returned", day: targetDay };
    };

    // Exactly 90 fully elapsed account-local dates; the incomplete current local
    // day is excluded, so profile pending is 0.
    const range = lastCompleteLocalDateRange(now, timezone, 90);
    const weekStartsOn = prefRows[0]?.weekStartsOn === 0 ? 0 : 1;
    const followThrough = summarizeFollowThrough({
      habits: habitRows.map((habit) => ({
        habitId: habit.id,
        habitName: habit.name,
        isActive: habit.isActive,
        schedules: habitData.schedulesByHabit.get(habit.id) ?? [],
        exceptions: habitData.exceptionsByHabit.get(habit.id) ?? [],
        logs: habitData.logsByHabit.get(habit.id) ?? [],
        restoredDates: habitData.restoredByHabit.get(habit.id),
      })),
      startDate: range.startDate,
      endDate: range.endDate,
      incompleteLocalDate: undefined,
      weekStartsOn,
    });

    const rewards = summarizeRewards({
      transactions: transactionRows.map((row) => ({
        kind: row.kind,
        source: row.source,
        amount: row.amountResolve,
        day: utcDay(row.createdAt.getTime()),
      })),
      achievements: achievementRows.map((row) => ({
        code: row.achievementCode,
        day: utcDay(row.earnedAt.getTime()),
      })),
      startDay: "0000-01-01",
      endDay: "9999-12-31",
    });

    const achievements: AccountAchievementItem[] = achievementRows.map((row) => ({
      code: row.achievementCode,
      name: achievementDefinitionFor(row.achievementCode)?.name ?? row.achievementCode,
      earnedDate: row.earnedDate,
      habitName: row.habitNameSnapshot,
      streak: row.streakAtAward,
    }));

    return {
      state: "ready",
      data: {
        name: user.name,
        createdAt: user.createdAt.toISOString(),
        timezone,
        signupWeek: utcWeekStart(user.createdAt),
        firstHabitOn,
        firstValidCheckInOn,
        return7: returnMilestone(7),
        return30: returnMilestone(30),
        followThrough,
        rewards,
        achievements,
      },
    };
  } catch {
    console.warn("[owner] Account profile unavailable");
    return { state: "unavailable" };
  }
}
