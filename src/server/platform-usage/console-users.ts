/**
 * Per-account owner console summaries (read-only; no schema changes).
 *
 * One batch read of the workspace tables feeds the owner overview, the account
 * directory and the extended account profile, so every owner screen reports the
 * same streak, consistency and status numbers.
 */
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import {
  lastCompleteLocalDateRange,
  summarizeFollowThrough,
  validCheckInDates,
  type FollowThroughHabitInput,
} from "@/domain/account-analytics";
import {
  addDays,
  habitDayStatus,
  localDateForInstant,
  scheduledOpportunitiesForRange,
} from "@/domain/schedule";
import {
  consistencyRate,
  currentStreakFromStatuses,
  ownerUserStatus,
  type OwnerUserStatus,
} from "@/domain/owner-console";
import type { HabitLog, HabitStatus } from "@/domain/types";
import { recomputeWalletTotals } from "@/domain/resolve";
import {
  db,
  focusSessions,
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  readingSessions,
  resolveTransactions,
  resolveWallets,
  restoreBaseline,
  restoreHistory,
  sessions,
  tasks,
  userAchievements,
  userPerks,
  userPreferences,
  users,
} from "@/server/db";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { toPerkGrantView, type PerkGrantView } from "@/server/dal/perks-repository";
import { encodeAccountRef } from "./account-ref";
import {
  exceptionSelection,
  groupHabitData,
  habitSelection,
  logSelection,
  pushItem,
  resolveTimezone,
  scheduleSelection,
} from "./account-analytics";

export interface ConsoleHabitRow {
  habitId: string;
  name: string;
  isActive: boolean;
  streak: number;
  completed30d: number;
  planned30d: number;
  consistency30d: number | null;
  lastCheckInOn: string | null;
}

export interface ConsoleUserRow {
  userId: string;
  ref: string;
  name: string;
  email: string;
  image: string | null;
  timezone: string;
  createdAt: string;
  createdOn: string;
  lastActiveOn: string | null;
  totalLogins: number;
  streak: number;
  streakSevenDaysAgo: number;
  consistency30d: number | null;
  completed30d: number;
  planned30d: number;
  habitsActive: number;
  habitsTotal: number;
  achievements: number;
  achievementsLast30d: number;
  resolveBalance: number;
  activePerks: PerkGrantView[];
  hasPremium: boolean;
  activeLast30: boolean;
  activePrev30: boolean;
  status: OwnerUserStatus;
  habits: ConsoleHabitRow[];
}

const userSelection = {
  id: users.id,
  name: users.name,
  email: users.email,
  image: users.image,
  timezone: users.timezone,
  createdAt: users.createdAt,
};

const THIRTY_DAYS_MS = 30 * 86_400_000;
const STREAK_CHUNK_DAYS = 366;

function maxDate(dates: Iterable<string>): string | null {
  let max: string | null = null;
  for (const date of dates) {
    if (max === null || date > max) max = date;
  }
  return max;
}

function streakInputsForHabit(
  habit: FollowThroughHabitInput,
  validDates: ReadonlySet<string>,
  restoredOn: string | null,
  todayLocal: string,
  weekAgo: string
) {
  const scheduledDates: string[] = [];
  const statusByDate = new Map<string, HabitStatus>();
  const firstSchedule = habit.schedules.map((schedule) => schedule.effectiveFrom).sort()[0];
  if (!firstSchedule) return { scheduledDates, statusByDate };
  let start: string | undefined;
  for (const date of validDates) {
    if (date < firstSchedule || (restoredOn && date < restoredOn)) continue;
    if (!start || date < start) start = date;
  }
  if (!start) return { scheduledDates, statusByDate };

  const excluded = new Set(habit.restoredDates);
  const logsByDate = new Map<string, HabitLog[]>();
  for (const log of habit.logs) {
    if (log.date < start || log.date > todayLocal) continue;
    if (log.isSkip || log.plannedBreak) excluded.add(log.date);
    else if (log.date === todayLocal || log.date === weekAgo) pushItem(logsByDate, log.date, log);
  }
  // Expand backwards in bounded requests, never before the first possible
  // completion. A missed day strictly before both grace dates ends both runs.
  const schedules = [...habit.schedules];
  const exceptions = [...habit.exceptions];
  let end = todayLocal;
  while (end >= start) {
    const floor = addDays(end, 1 - STREAK_CHUNK_DAYS);
    const from: string = floor < start ? start : floor;
    const dueByDate = new Map<string, number[]>();
    const opportunities = scheduledOpportunitiesForRange(
      schedules,
      exceptions,
      from,
      end,
      habit.habitId
    );
    for (const { date, occurrence } of opportunities) {
      if (!excluded.has(date)) pushItem(dueByDate, date, occurrence);
    }
    for (const [date, due] of [...dueByDate].reverse()) {
      scheduledDates.push(date);
      if (validDates.has(date)) {
        statusByDate.set(date, 1);
        continue;
      }
      if (date < weekAgo) return { scheduledDates, statusByDate };
      // An explicit miss, partial or ineligible completion is not unlogged.
      const logs = logsByDate.get(date);
      if (logs && habitDayStatus(due, logs) !== undefined) statusByDate.set(date, 0);
    }
    if (from === start) break;
    end = addDays(from, -1);
  }
  return { scheduledDates, statusByDate };
}

export async function loadConsoleUsers(
  now: Date = new Date(),
  userId?: string
): Promise<ConsoleUserRow[]> {
  await requirePlatformOwner();

  const forAccount = (column: AnySQLiteColumn) =>
    userId === undefined ? undefined : eq(column, userId);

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
    sessionRows,
    achievementRows,
    perkRows,
    walletRows,
    fallbackLedgerRows,
  ] = await db.batch([
    db.select(userSelection).from(users).where(forAccount(users.id)),
    db
      .select({ userId: userPreferences.userId, weekStartsOn: userPreferences.weekStartsOn })
      .from(userPreferences)
      .where(forAccount(userPreferences.userId)),
    db
      .select({ ...habitSelection, restoredOn: restoreBaseline.restoredDate })
      .from(habits)
      .leftJoin(
        restoreBaseline,
        and(eq(restoreBaseline.userId, habits.userId), eq(restoreBaseline.habitId, habits.id))
      )
      .where(forAccount(habits.userId)),
    db
      .select(scheduleSelection)
      .from(habitScheduleVersions)
      .where(forAccount(habitScheduleVersions.userId)),
    db
      .select(exceptionSelection)
      .from(habitScheduleExceptions)
      .where(forAccount(habitScheduleExceptions.userId)),
    db.select(logSelection).from(habitLogs).where(forAccount(habitLogs.userId)),
    db
      .select({
        userId: restoreHistory.userId,
        habitId: restoreHistory.habitId,
        date: restoreHistory.date,
      })
      .from(restoreHistory)
      .where(forAccount(restoreHistory.userId)),
    db
      .select({ userId: tasks.userId, completedAt: tasks.completedAt })
      .from(tasks)
      .where(and(forAccount(tasks.userId), eq(tasks.status, "completed"), isNotNull(tasks.completedAt))),
    db
      .select({ userId: focusSessions.userId, startedAt: focusSessions.startedAt })
      .from(focusSessions)
      .where(
        and(
          forAccount(focusSessions.userId),
          eq(focusSessions.status, "completed"),
          eq(focusSessions.kind, "focus")
        )
      ),
    db
      .select({ userId: readingSessions.userId, date: readingSessions.date })
      .from(readingSessions)
      .where(forAccount(readingSessions.userId)),
    db
      .select({
        userId: sessions.userId,
        createdAt: sessions.createdAt,
        updatedAt: sessions.updatedAt,
      })
      .from(sessions)
      .where(forAccount(sessions.userId)),
    db
      .select({ userId: userAchievements.userId, earnedAt: userAchievements.earnedAt })
      .from(userAchievements)
      .where(forAccount(userAchievements.userId)),
    db.select().from(userPerks).where(forAccount(userPerks.userId)),
    db
      .select({ userId: resolveWallets.userId, availableBalance: resolveWallets.availableBalance })
      .from(resolveWallets)
      .where(forAccount(resolveWallets.userId)),
    // Only read ledger amounts for accounts without a projection. Keep this
    // in the same batch so an existing wallet (including zero) always wins.
    db
      .select({
        userId: resolveTransactions.userId,
        kind: resolveTransactions.kind,
        amountResolve: resolveTransactions.amountResolve,
      })
      .from(resolveTransactions)
      .where(
        inArray(
          resolveTransactions.userId,
          db
            .select({ id: users.id })
            .from(users)
            .leftJoin(resolveWallets, eq(resolveWallets.userId, users.id))
            .where(and(forAccount(users.id), isNull(resolveWallets.userId)))
        )
      ),
  ]);

  const weekStartsOnByUser = new Map<string, number>();
  for (const row of prefRows) weekStartsOnByUser.set(row.userId, row.weekStartsOn);

  const habitsByUser = new Map<string, typeof habitRows>();
  for (const row of habitRows) pushItem(habitsByUser, row.userId, row);

  const habitData = groupHabitData(scheduleRows, exceptionRows, logRows, restoreRows);

  const sessionsByUser = new Map<string, Array<{ createdAt: Date; updatedAt: Date }>>();
  for (const row of sessionRows) {
    pushItem(sessionsByUser, row.userId, { createdAt: row.createdAt, updatedAt: row.updatedAt });
  }
  const tasksByUser = new Map<string, Date[]>();
  for (const row of taskRows) {
    if (row.completedAt) pushItem(tasksByUser, row.userId, row.completedAt);
  }
  const focusByUser = new Map<string, Date[]>();
  for (const row of focusRows) pushItem(focusByUser, row.userId, row.startedAt);
  const readingByUser = new Map<string, string[]>();
  for (const row of readingRows) pushItem(readingByUser, row.userId, row.date);
  const achievementsByUser = new Map<string, Date[]>();
  for (const row of achievementRows) pushItem(achievementsByUser, row.userId, row.earnedAt);
  const perksByUser = new Map<string, typeof perkRows>();
  for (const row of perkRows) pushItem(perksByUser, row.userId, row);
  const walletByUser = new Map<string, number>();
  for (const row of walletRows) walletByUser.set(row.userId, row.availableBalance);
  const fallbackByUser = new Map<string, typeof fallbackLedgerRows>();
  for (const row of fallbackLedgerRows) pushItem(fallbackByUser, row.userId, row);

  const nowMs = now.getTime();

  const rows: ConsoleUserRow[] = [];
  for (const user of userRows) {
    const timezone = resolveTimezone(user.timezone);
    const todayLocal = localDateForInstant(now, timezone);
    const weekAgo = addDays(todayLocal, -7);
    const createdOn = localDateForInstant(user.createdAt, timezone);
    const userHabits = habitsByUser.get(user.id) ?? [];
    const weekStartsOn = weekStartsOnByUser.get(user.id) === 0 ? 0 : 1;
    const followThroughRange = lastCompleteLocalDateRange(now, timezone, 30);

    const activeDates: string[] = [];
    const last30Start = addDays(todayLocal, -29);
    const prev30End = addDays(todayLocal, -30);
    const prev30Start = addDays(todayLocal, -59);
    let activeLast30 = false;
    let activePrev30 = false;

    const habitRowsForUser: ConsoleHabitRow[] = [];
    let bestStreak = 0;
    let bestStreakSevenDaysAgo = 0;
    let totalCompleted = 0;
    let totalPlanned = 0;
    for (const habit of userHabits) {
      const input = {
        habitId: habit.id,
        isActive: habit.isActive,
        schedules: habitData.schedulesByHabit.get(habit.id) ?? [],
        exceptions: habitData.exceptionsByHabit.get(habit.id) ?? [],
        logs: habitData.logsByHabit.get(habit.id) ?? [],
        restoredDates: habitData.restoredByHabit.get(habit.id),
      };
      const checkIns = validCheckInDates({ ...input, to: todayLocal });
      for (const date of checkIns) {
        if (date >= last30Start) activeLast30 = true;
        if (date >= prev30Start && date <= prev30End) activePrev30 = true;
      }
      const lastCheckInOn = maxDate(checkIns);
      if (lastCheckInOn) activeDates.push(lastCheckInOn);

      const { scheduledDates, statusByDate } = streakInputsForHabit(
        input,
        checkIns,
        habit.restoredOn,
        todayLocal,
        weekAgo
      );
      const streak = currentStreakFromStatuses({
        statusByDate,
        scheduledDates,
        todayKey: todayLocal,
      });
      const streakSevenDaysAgo = currentStreakFromStatuses({
        statusByDate,
        scheduledDates,
        todayKey: weekAgo,
      });
      if (habit.isActive) {
        bestStreak = Math.max(bestStreak, streak);
        bestStreakSevenDaysAgo = Math.max(bestStreakSevenDaysAgo, streakSevenDaysAgo);
      }

      const followThrough = summarizeFollowThrough({
        habits: [input],
        startDate: followThroughRange.startDate,
        endDate: followThroughRange.endDate,
        incompleteLocalDate: undefined,
        weekStartsOn,
      });
      const completed30d = followThrough.totals.completed;
      const planned30d = followThrough.totals.planned;
      totalCompleted += completed30d;
      totalPlanned += planned30d;

      habitRowsForUser.push({
        habitId: habit.id,
        name: habit.name,
        isActive: habit.isActive,
        streak,
        completed30d,
        planned30d,
        consistency30d: consistencyRate(completed30d, planned30d),
        lastCheckInOn,
      });
    }

    for (const session of sessionsByUser.get(user.id) ?? []) {
      const latest = new Date(Math.max(session.updatedAt.getTime(), session.createdAt.getTime()));
      activeDates.push(localDateForInstant(latest, timezone));
    }
    for (const completedAt of tasksByUser.get(user.id) ?? []) {
      activeDates.push(localDateForInstant(completedAt, timezone));
    }
    for (const startedAt of focusByUser.get(user.id) ?? []) {
      activeDates.push(localDateForInstant(startedAt, timezone));
    }
    for (const date of readingByUser.get(user.id) ?? []) activeDates.push(date);
    const lastActiveOn = maxDate(activeDates);

    const achievementTimes = achievementsByUser.get(user.id) ?? [];
    const achievementsLast30d = achievementTimes.filter(
      (earnedAt) =>
        earnedAt.getTime() > nowMs - THIRTY_DAYS_MS && earnedAt.getTime() <= nowMs
    ).length;

    const activePerks = (perksByUser.get(user.id) ?? [])
      .map((row) => toPerkGrantView(row, now))
      .filter((perk) => perk.state === "active");

    rows.push({
      userId: user.id,
      ref: encodeAccountRef(user.id),
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      timezone,
      createdAt: user.createdAt.toISOString(),
      createdOn,
      lastActiveOn,
      totalLogins: (sessionsByUser.get(user.id) ?? []).length,
      streak: bestStreak,
      streakSevenDaysAgo: bestStreakSevenDaysAgo,
      consistency30d: consistencyRate(totalCompleted, totalPlanned),
      completed30d: totalCompleted,
      planned30d: totalPlanned,
      habitsActive: userHabits.filter((habit) => habit.isActive).length,
      habitsTotal: userHabits.length,
      achievements: achievementTimes.length,
      achievementsLast30d,
      resolveBalance: walletByUser.get(user.id) ??
        recomputeWalletTotals(fallbackByUser.get(user.id) ?? []).availableBalance,
      activePerks,
      hasPremium: activePerks.some((perk) => perk.perkKind === "premium"),
      activeLast30,
      activePrev30,
      status: ownerUserStatus({ createdOn, lastActiveOn, todayKey: todayLocal }),
      habits: habitRowsForUser,
    });
  }

  rows.sort((a, b) => {
    const created = b.createdAt.localeCompare(a.createdAt);
    if (created !== 0) return created;
    return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  });
  return rows;
}
