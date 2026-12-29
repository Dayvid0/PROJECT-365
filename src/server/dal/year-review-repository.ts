import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { getDailyConquestScoresForRange } from "@/domain/conquest";
import {
  addDays,
  localDateForInstant,
  scheduledOpportunitiesForRange,
  summarizeOpportunities,
} from "@/domain/schedule";
import type { Habit, HabitLog, HabitSchedule, ScheduleException } from "@/domain/types";
import { db } from "@/server/db";
import {
  focusSessions,
  goals,
  habitLogs,
  habits,
  habitScheduleExceptions,
  habitScheduleVersions,
  journalEntries,
  readingBooks,
  readingSessions,
  tasks,
  users,
} from "@/server/db/schema";

export interface YearReviewMonth {
  month: string; // YYYY-MM
  label: string; // Jan, Feb, ...
  completionRate: number | null; // 0..100
  completed: number;
  scheduled: number;
  conqueredDays: number;
}

export interface YearReviewTopHabit {
  habitId: string;
  name: string;
  color: string;
  completionRate: number; // 0..100
  completed: number;
  scheduled: number;
}

export interface YearReviewPayload {
  year: number;
  range: { from: string; to: string };
  firstName: string;
  habits: {
    overallRate: number | null; // 0..100
    completedCheckIns: number;
    scheduledOpportunities: number;
    activeHabitsCount: number;
    bestHabit: YearReviewTopHabit | null;
    topHabits: YearReviewTopHabit[];
    conqueredDays: number;
    bestConquestStreak: number;
    bestMonth: YearReviewMonth | null;
    monthly: YearReviewMonth[];
  };
  focus: {
    totalSeconds: number;
    sessionsCount: number;
  };
  reading: {
    pagesRead: number;
    minutesRead: number;
    sessionsCount: number;
    booksFinished: number;
  };
  journal: {
    entriesCount: number;
  };
  tasks: {
    completedCount: number;
  };
  goals: {
    completedCount: number;
    activeCount: number;
  };
  hasData: boolean;
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function toHabit(r: typeof habits.$inferSelect): Habit {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    category: r.category,
    order: r.position,
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
    color: r.color,
    kind: r.kind,
    targetValue: r.targetValue ?? null,
    unit: r.unit ?? null,
    targetDurationSeconds: r.targetDurationSeconds ?? null,
  };
}

function toLog(r: typeof habitLogs.$inferSelect): HabitLog {
  return {
    habitId: r.habitId,
    date: r.date,
    status: r.status as HabitLog["status"],
    updatedAt: r.updatedAt.toISOString(),
    occurrence: r.occurrence,
    value: r.value,
    unit: r.unit,
    note: r.note,
    source: r.source,
    startedAt: r.startedAt?.toISOString() ?? null,
    endedAt: r.endedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    editedAt: r.editedAt?.toISOString() ?? null,
  };
}

function toSchedule(r: typeof habitScheduleVersions.$inferSelect): HabitSchedule {
  return {
    id: r.id,
    habitId: r.habitId,
    version: r.version,
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo,
    cadence: r.cadence,
    weekdays: r.weekdays ?? [],
    timesPerWeek: r.timesPerWeek,
    intervalDays: r.intervalDays,
    monthDay: r.monthDay,
    timesPerDay: r.timesPerDay,
    targetValue: r.targetValue,
    unit: r.unit,
    targetDurationSeconds: r.targetDurationSeconds,
    dayStartMinute: r.dayStartMinute,
    timezone: r.timezone,
    anchorDate: r.anchorDate,
    createdAt: r.createdAt.toISOString(),
  };
}

function toException(r: typeof habitScheduleExceptions.$inferSelect): ScheduleException {
  return {
    id: r.id,
    habitId: r.habitId,
    kind: r.kind,
    startDate: r.startDate,
    endDate: r.endDate,
    reason: r.reason ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function getYearInReview(userId: string, year: number, now = new Date()): Promise<YearReviewPayload> {
  const today = localDateForInstant(now, "UTC", 0);
  const from = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const to = yearEnd > today ? today : yearEnd;

  const [
    userRow,
    habitRows,
    logRows,
    scheduleRows,
    exceptionRows,
    focusRows,
    readingSessionRows,
    readingBookRows,
    journalRows,
    taskRows,
    goalRows,
  ] = await Promise.all([
    db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1),
    db.select().from(habits).where(eq(habits.userId, userId)),
    db
      .select()
      .from(habitLogs)
      .where(and(eq(habitLogs.userId, userId), gte(habitLogs.date, from), lte(habitLogs.date, to))),
    db.select().from(habitScheduleVersions).where(eq(habitScheduleVersions.userId, userId)),
    db.select().from(habitScheduleExceptions).where(eq(habitScheduleExceptions.userId, userId)),
    db
      .select({
        durationSeconds: focusSessions.durationSeconds,
        startedAt: focusSessions.startedAt,
        endedAt: focusSessions.endedAt,
      })
      .from(focusSessions)
      .where(and(eq(focusSessions.userId, userId), eq(focusSessions.status, "completed"), eq(focusSessions.kind, "focus"))),
    db
      .select({ pagesRead: readingSessions.pagesRead, minutes: readingSessions.minutes })
      .from(readingSessions)
      .where(and(eq(readingSessions.userId, userId), gte(readingSessions.date, from), lte(readingSessions.date, to))),
    db
      .select({
        totalPages: readingBooks.totalPages,
        currentPage: readingBooks.currentPage,
        updatedAt: readingBooks.updatedAt,
      })
      .from(readingBooks)
      .where(eq(readingBooks.userId, userId)),
    db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt), eq(journalEntries.isDraft, false), gte(journalEntries.entryDate, from), lte(journalEntries.entryDate, to))),
    db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.status, "completed"),
          gte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, from),
          lte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, to)
        )
      ),
    db.select({ status: goals.status, updatedAt: goals.updatedAt }).from(goals).where(eq(goals.userId, userId)),
  ]);

  const firstName = (userRow[0]?.name ?? "").trim().split(/\s+/)[0] || "Member";
  const habitList = habitRows.map(toHabit);
  const logList = logRows.map(toLog);
  const scheduleList = scheduleRows.map(toSchedule);
  const exceptionList = exceptionRows.map(toException);

  const opportunities =
    to >= from
      ? scheduledOpportunitiesForRange(scheduleList, exceptionList, from, to)
      : [];

  const overallSummary = opportunities.length > 0 ? summarizeOpportunities(logList, opportunities) : null;
  const overallRate = overallSummary ? Math.round(overallSummary.completionRate * 100) : null;

  // Per-habit breakdown
  const oppsByHabit = new Map<string, typeof opportunities>();
  for (const opp of opportunities) {
    const list = oppsByHabit.get(opp.habitId) ?? [];
    list.push(opp);
    oppsByHabit.set(opp.habitId, list);
  }
  const logsByHabit = new Map<string, HabitLog[]>();
  for (const log of logList) {
    const list = logsByHabit.get(log.habitId) ?? [];
    list.push(log);
    logsByHabit.set(log.habitId, list);
  }

  const habitRanks: YearReviewTopHabit[] = [];
  for (const habit of habitList) {
    const hOpps = oppsByHabit.get(habit.id) ?? [];
    if (hOpps.length === 0) continue;
    const summary = summarizeOpportunities(logsByHabit.get(habit.id) ?? [], hOpps);
    if (summary.completed === 0) continue;
    habitRanks.push({
      habitId: habit.id,
      name: habit.name,
      color: habit.color,
      completionRate: Math.round(summary.completionRate * 100),
      completed: summary.completed,
      scheduled: summary.scheduled,
    });
  }
  habitRanks.sort((a, b) => b.completionRate - a.completionRate || b.completed - a.completed);

  // Daily conquest scores across the year (capped to [from, to])
  const conquestScores =
    to >= from
      ? getDailyConquestScoresForRange({
          habits: habitList,
          logs: logList,
          schedules: scheduleList,
          exceptions: exceptionList,
          startDate: from,
          endDate: to,
        })
      : [];

  let conqueredDays = 0;
  let bestConquestStreak = 0;
  let runningStreak = 0;
  const conqueredByMonth = new Map<string, number>();

  for (const day of conquestScores) {
    const hasScheduled = day.pillars.some((p) => !p.isEmpty);
    if (day.isConquered) {
      conqueredDays += 1;
      runningStreak += 1;
      if (runningStreak > bestConquestStreak) bestConquestStreak = runningStreak;
      const m = day.date.slice(0, 7);
      conqueredByMonth.set(m, (conqueredByMonth.get(m) ?? 0) + 1);
    } else if (hasScheduled) {
      runningStreak = 0;
    }
  }

  // Monthly breakdown (Jan..Dec)
  const monthly: YearReviewMonth[] = MONTH_LABELS.map((label, index) => {
    const monthNum = String(index + 1).padStart(2, "0");
    const monthKey = `${year}-${monthNum}`;
    const mOpps = opportunities.filter((o) => o.date.startsWith(monthKey));
    if (mOpps.length === 0) {
      return {
        month: monthKey,
        label,
        completionRate: null,
        completed: 0,
        scheduled: 0,
        conqueredDays: conqueredByMonth.get(monthKey) ?? 0,
      };
    }
    const mLogs = logList.filter((l) => l.date.startsWith(monthKey));
    const summary = summarizeOpportunities(mLogs, mOpps);
    return {
      month: monthKey,
      label,
      completionRate: Math.round(summary.completionRate * 100),
      completed: summary.completed,
      scheduled: summary.scheduled,
      conqueredDays: conqueredByMonth.get(monthKey) ?? 0,
    };
  });

  const bestMonth =
    monthly
      .filter((m) => m.completionRate !== null && m.scheduled > 0)
      .sort((a, b) => (b.completionRate ?? 0) - (a.completionRate ?? 0) || b.completed - a.completed)[0] ?? null;

  // Focus sessions in [from, to]
  const focusInRange = focusRows.filter((r) => {
    const dateKey = r.endedAt ? isoDate(r.endedAt) : isoDate(r.startedAt);
    return dateKey >= from && dateKey <= to;
  });
  const totalFocusSeconds = focusInRange.reduce((sum, r) => sum + Math.max(0, r.durationSeconds ?? 0), 0);

  // Reading
  const pagesRead = readingSessionRows.reduce((sum, r) => sum + Math.max(0, r.pagesRead), 0);
  const minutesRead = readingSessionRows.reduce((sum, r) => sum + Math.max(0, r.minutes), 0);
  const booksFinished = readingBookRows.filter((b) => {
    if (b.totalPages <= 0 || b.currentPage < b.totalPages) return false;
    const updated = isoDate(b.updatedAt);
    return updated >= from && updated <= to;
  }).length;

  const completedGoals = goalRows.filter((g) => g.status === "completed").length;
  const activeGoals = goalRows.filter((g) => g.status === "active").length;

  const hasData =
    opportunities.length > 0 ||
    logList.length > 0 ||
    focusInRange.length > 0 ||
    readingSessionRows.length > 0 ||
    journalRows.length > 0 ||
    taskRows.length > 0;

  return {
    year,
    range: { from, to: to >= from ? to : addDays(from, 0) },
    firstName,
    habits: {
      overallRate,
      completedCheckIns: overallSummary?.completed ?? 0,
      scheduledOpportunities: overallSummary?.scheduled ?? 0,
      activeHabitsCount: habitList.filter((h) => h.isActive).length,
      bestHabit: habitRanks[0] ?? null,
      topHabits: habitRanks.slice(0, 5),
      conqueredDays,
      bestConquestStreak,
      bestMonth,
      monthly,
    },
    focus: {
      totalSeconds: totalFocusSeconds,
      sessionsCount: focusInRange.length,
    },
    reading: {
      pagesRead,
      minutesRead,
      sessionsCount: readingSessionRows.length,
      booksFinished,
    },
    journal: {
      entriesCount: journalRows.length,
    },
    tasks: {
      completedCount: taskRows.length,
    },
    goals: {
      completedCount: completedGoals,
      activeCount: activeGoals,
    },
    hasData,
  };
}
