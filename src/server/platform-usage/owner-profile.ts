/**
 * Extended owner-console account profile: the base analytics profile plus the
 * console summary fields, a merged recent-activity feed and the full perk grant
 * history. Every successful read records one audit row before returning.
 */
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { achievementDefinitionFor } from "@/domain/achievements";
import { validCheckInDates } from "@/domain/account-analytics";
import type { OwnerUserStatus } from "@/domain/owner-console";
import { localDateForInstant } from "@/domain/schedule";
import {
  db,
  focusSessions,
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  readingBooks,
  readingSessions,
  resolveTransactions,
  restoreHistory,
  tasks,
  userAchievements,
  users,
} from "@/server/db";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { recordOwnerAudit } from "@/server/dal/owner-audit";
import { listPerksForUser, type PerkGrantView } from "@/server/dal/perks-repository";
import { decodeAccountRef } from "./account-ref";
import {
  exceptionSelection,
  groupHabitData,
  habitSelection,
  logSelection,
  scheduleSelection,
  type HabitBase,
} from "./account-analytics";
import {
  loadOwnerAccountProfile,
  type AccountProfile,
} from "./account-analytics";
import { loadConsoleUsers, type ConsoleHabitRow } from "./console-users";

export interface OwnerProfileActivityItem {
  kind: "checkin" | "task" | "focus" | "reading" | "achievement" | "resolve";
  label: string;
  detail: string | null;
  date: string;
  at: string | null;
}

export interface OwnerConsoleProfile extends AccountProfile {
  userId: string;
  email: string;
  image: string | null;
  status: OwnerUserStatus;
  lastActiveOn: string | null;
  totalLogins: number;
  streak: number;
  consistency30d: number | null;
  completed30d: number;
  planned30d: number;
  resolveBalance: number;
  habits: ConsoleHabitRow[];
  activity: OwnerProfileActivityItem[];
  perks: PerkGrantView[];
  activePerks: PerkGrantView[];
}

export type OwnerConsoleProfileResult =
  | { state: "missing" }
  | { state: "unavailable" }
  | { state: "ready"; data: OwnerConsoleProfile };

const MAX_ACTIVITY_ITEMS = 15;
const SAMPLE_CHECKINS_PER_HABIT = 5;
const SAMPLE_ITEMS_PER_SOURCE = 10;

function resolveActivityLabel(kind: string): string {
  switch (kind) {
    case "earn":
      return "Habit completed";
    case "reversal":
      return "Habit completion reversed";
    case "adjustment":
      return "Balance adjustment";
    case "spend":
      return "Rewards spent";
    case "refund":
      return "Rewards refunded";
    default:
      return kind;
  }
}

function compareActivity(a: OwnerProfileActivityItem, b: OwnerProfileActivityItem): number {
  const byDate = b.date.localeCompare(a.date);
  if (byDate !== 0) return byDate;
  // Stable sort preserves the fixed source order and each query's ID tie-break.
  if (a.at === b.at) return 0;
  if (a.at === null) return 1;
  if (b.at === null) return -1;
  return b.at.localeCompare(a.at);
}

export async function loadOwnerConsoleProfile(
  accountRef: string,
  activityMode?: "recent"
): Promise<OwnerConsoleProfileResult> {
  const { user: actor } = await requirePlatformOwner();
  const base = await loadOwnerAccountProfile(accountRef);
  if (base.state !== "ready") return base;

  const userId = decodeAccountRef(accountRef);
  if (!userId) return { state: "missing" };

  const now = new Date();
  const [summary] = await loadConsoleUsers(now, userId);
  if (!summary) return { state: "missing" };

  const timezone = base.data.timezone;
  const todayLocal = localDateForInstant(now, timezone);
  // The overview samples across sources. On the Activity tab any one source
  // (including one habit) can supply the entire newest-first list.
  const recent = activityMode === "recent";
  const sourceLimit = recent ? MAX_ACTIVITY_ITEMS : SAMPLE_ITEMS_PER_SOURCE;
  const checkInLimit = recent ? MAX_ACTIVITY_ITEMS : SAMPLE_CHECKINS_PER_HABIT;

  const [
    userRows,
    habitRows,
    scheduleRows,
    exceptionRows,
    logRows,
    restoreRows,
    taskRows,
    focusRows,
    readingRows,
    achievementRows,
    transactionRows,
  ] = await db.batch([
    db.select({ email: users.email, image: users.image }).from(users).where(eq(users.id, userId)).limit(1),
    db.select(habitSelection).from(habits).where(eq(habits.userId, userId)).orderBy(desc(habits.id)),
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
      .select({ title: tasks.title, completedAt: tasks.completedAt })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), eq(tasks.status, "completed"), isNotNull(tasks.completedAt)))
      .orderBy(desc(tasks.completedAt), desc(tasks.id))
      .limit(sourceLimit),
    db
      .select({ startedAt: focusSessions.startedAt, durationSeconds: focusSessions.durationSeconds })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          eq(focusSessions.status, "completed"),
          eq(focusSessions.kind, "focus")
        )
      )
      .orderBy(desc(focusSessions.startedAt), desc(focusSessions.id))
      .limit(sourceLimit),
    db
      .select({
        date: readingSessions.date,
        pagesRead: readingSessions.pagesRead,
        minutes: readingSessions.minutes,
        title: readingBooks.title,
      })
      .from(readingSessions)
      .innerJoin(readingBooks, eq(readingSessions.bookId, readingBooks.id))
      .where(eq(readingSessions.userId, userId))
      .orderBy(desc(readingSessions.date), desc(readingSessions.id))
      .limit(sourceLimit),
    db
      .select({
        achievementCode: userAchievements.achievementCode,
        earnedDate: userAchievements.earnedDate,
        earnedAt: userAchievements.earnedAt,
      })
      .from(userAchievements)
      .where(eq(userAchievements.userId, userId))
      .orderBy(
        ...(recent ? [desc(userAchievements.earnedDate)] : []),
        desc(userAchievements.earnedAt),
        desc(userAchievements.id)
      )
      .limit(sourceLimit),
    db
      .select({
        kind: resolveTransactions.kind,
        amountResolve: resolveTransactions.amountResolve,
        reason: resolveTransactions.reason,
        createdAt: resolveTransactions.createdAt,
      })
      .from(resolveTransactions)
      .where(eq(resolveTransactions.userId, userId))
      .orderBy(desc(resolveTransactions.createdAt), desc(resolveTransactions.id))
      .limit(sourceLimit),
  ]);

  const perks = await listPerksForUser(userId, now);

  const habitData = groupHabitData(scheduleRows, exceptionRows, logRows, restoreRows);
  const habitNames = new Map<string, string>();
  for (const habit of habitRows as HabitBase[]) habitNames.set(habit.id, habit.name);

  const activity: OwnerProfileActivityItem[] = [];
  for (const habit of habitRows) {
    const dates = validCheckInDates({
      habitId: habit.id,
      logs: habitData.logsByHabit.get(habit.id) ?? [],
      schedules: habitData.schedulesByHabit.get(habit.id) ?? [],
      exceptions: habitData.exceptionsByHabit.get(habit.id) ?? [],
      restoredDates: habitData.restoredByHabit.get(habit.id),
      to: todayLocal,
    });
    const newest = [...dates].sort().reverse().slice(0, checkInLimit);
    for (const date of newest) {
      activity.push({
        kind: "checkin",
        label: habitNames.get(habit.id) ?? habit.name,
        detail: "Valid check-in",
        date,
        at: null,
      });
    }
  }

  for (const task of taskRows) {
    if (!task.completedAt) continue;
    activity.push({
      kind: "task",
      label: task.title,
      detail: "Task completed",
      date: localDateForInstant(task.completedAt, timezone),
      at: task.completedAt.toISOString(),
    });
  }

  for (const focus of focusRows) {
    const duration = focus.durationSeconds < 60
      ? `${focus.durationSeconds} sec`
      : `${Math.round(focus.durationSeconds / 60)} min`;
    activity.push({
      kind: "focus",
      label: `${duration} focus`,
      detail: "Focus session",
      date: localDateForInstant(focus.startedAt, timezone),
      at: focus.startedAt.toISOString(),
    });
  }

  for (const reading of readingRows) {
    activity.push({
      kind: "reading",
      label: reading.title,
      detail: `${reading.pagesRead} pages`,
      date: reading.date,
      at: null,
    });
  }

  for (const achievement of achievementRows) {
    activity.push({
      kind: "achievement",
      label:
        achievementDefinitionFor(achievement.achievementCode)?.name ??
        achievement.achievementCode,
      detail: "Achievement earned",
      date: achievement.earnedDate,
      at: achievement.earnedAt.toISOString(),
    });
  }

  for (const transaction of transactionRows) {
    const amount = transaction.amountResolve;
    activity.push({
      kind: "resolve",
      label: resolveActivityLabel(transaction.kind),
      detail: `${amount > 0 ? "+" : ""}${amount} RESOLVE`,
      date: localDateForInstant(transaction.createdAt, timezone),
      at: transaction.createdAt.toISOString(),
    });
  }

  activity.sort(compareActivity);
  const recentActivity = activity.slice(0, MAX_ACTIVITY_ITEMS);

  await recordOwnerAudit({
    actorId: actor.id,
    action: "account_viewed",
    targetUserId: userId,
    metadata: { accountRef },
  });

  const user = userRows[0];
  return {
    state: "ready",
    data: {
      ...base.data,
      userId,
      email: user?.email ?? "",
      image: user?.image ?? null,
      status: summary.status,
      lastActiveOn: summary.lastActiveOn,
      totalLogins: summary.totalLogins,
      streak: summary.streak,
      consistency30d: summary.consistency30d,
      completed30d: summary.completed30d,
      planned30d: summary.planned30d,
      resolveBalance: summary.resolveBalance,
      habits: summary.habits,
      activity: recentActivity,
      perks,
      activePerks: summary.activePerks,
    },
  };
}
