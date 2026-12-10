import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { HabitLog } from "@/domain/types";
import type { OverviewFinanceSection, OverviewGoalPreview, OverviewHabitsSection, OverviewPlannerSection, OverviewPulseSection, OverviewReadingSection, OverviewResponse, OverviewSection, OverviewTaskSection } from "@/domain/overview";
import { goalProgressPercent, goalProgressText, nextUncompletedMilestone } from "@/domain/goals";
import { focusSecondsByDay } from "@/domain/focus";
import { habitDayStatus, scheduledOpportunitiesForRange, summarizeOpportunities } from "@/domain/schedule";
import { financeRepository } from "@/server/dal/finance-repository";
import { focusRepository } from "@/server/dal/focus-repository";
import { goalRepository } from "@/server/dal/goal-repository";
import { plannerRepository } from "@/server/dal/planner-repository";
import { taskRepository } from "@/server/dal/task-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db } from "@/server/db";
import { tasks as tasksSchema } from "@/server/db/schema";

function dateInTimezone(instant: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function unavailable<T>(): OverviewSection<T> {
  return { unavailable: true };
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export class OverviewRepository {
  async get(userId: string, date: string): Promise<OverviewResponse> {
    const profile = await workspaceRepository.getProfile(userId).catch(() => null);
    const timezone = profile?.timezone ?? "UTC";
    const now = new Date();

    const [tasksSection, habitsSection, plannerSection, financeSection, focusSection, goalsSection, readingSection, pulseSection] = await Promise.all([
      (async (): Promise<OverviewSection<OverviewTaskSection>> => {
        try {
          const [todayList, overdueList] = await Promise.all([
            taskRepository.list(userId, { from: date, to: date, status: "all", limit: 100 }),
            taskRepository.list(userId, { due: "overdue", status: "all", limit: 100 }),
          ]);
          const today = todayList.tasks.filter((t) => !t.archivedAt && (t.scheduledOn === date || t.dueOn === date) && t.status !== "cancelled");
          const overdue = overdueList.tasks.filter((t) => !t.archivedAt && t.status !== "completed" && t.status !== "cancelled");
          const completedToday = today.filter((t) => t.status === "completed").length;
          return { today, overdue, completedToday };
        } catch {
          return unavailable<OverviewTaskSection>();
        }
      })(),
      (async (): Promise<OverviewSection<OverviewHabitsSection>> => {
        try {
          const [habits, schedules, exceptions, logs] = await Promise.all([
            workspaceRepository.listHabits(userId),
            workspaceRepository.listSchedules(userId),
            workspaceRepository.listExceptions(userId),
            workspaceRepository.listLogs(userId, date.slice(0, 7)),
          ]);
          const active = habits.filter((h) => h.isActive);
          let scheduled = 0;
          let completed = 0;
          let partial = 0;
          const dayProgress: (OverviewHabitsSection["today"][number] & { order: number })[] = [];
          for (const habit of active) {
            const opportunities = scheduledOpportunitiesForRange(schedules, exceptions, date, date, habit.id);
            const summary = summarizeOpportunities(logs, opportunities);
            scheduled += summary.scheduled;
            completed += summary.completed;
            partial += summary.partial;
            if (opportunities.length > 0) {
              const habitLogs = logs.filter((log) => log.habitId === habit.id && log.date === date);
              dayProgress.push({
                habitId: habit.id,
                name: habit.name,
                order: habit.order,
                status: habitDayStatus(opportunities.map((o) => o.occurrence), habitLogs) ?? null,
                fraction: summary.completionRate,
                scheduled: summary.scheduled,
                completed: summary.completed,
                partial: summary.partial,
              });
            }
          }
          // Bounded preview in the user's own habit order (the same order Today
          // uses), capped at 8. The aggregate counts above are the totals.
          dayProgress.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
          const today = dayProgress.slice(0, 8).map((item) => ({
            habitId: item.habitId,
            name: item.name,
            status: item.status,
            fraction: item.fraction,
            scheduled: item.scheduled,
            completed: item.completed,
            partial: item.partial,
          }));
          return { scheduled, completed, partial, today };
        } catch {
          return unavailable<OverviewHabitsSection>();
        }
      })(),
      (async (): Promise<OverviewSection<OverviewPlannerSection>> => {
        try {
          const projection = await plannerRepository.getRange(userId, { from: date, to: addDays(date, 7), includeHabits: true, includeCancelled: false });
          return {
            today: projection.items.filter((i) => i.date === date),
            next7Days: projection.items.filter((i) => i.date > date),
          };
        } catch {
          return unavailable<OverviewPlannerSection>();
        }
      })(),
      (async (): Promise<OverviewSection<OverviewFinanceSection>> => {
        try {
          const summary = await financeRepository.getSummary(userId);
          return { summary };
        } catch {
          return unavailable<OverviewFinanceSection>();
        }
      })(),
      (async (): Promise<OverviewSection<{ active: import("@/domain/focus").FocusSession | null; last7Days: { date: string; seconds: number }[] }>> => {
        try {
          const [active, sessions] = await Promise.all([
            focusRepository.getActive(userId),
            focusRepository.list(userId, 200),
          ]);
          const last7Days = focusSecondsByDay(sessions, { endDate: date, timezone, now });
          return { active, last7Days };
        } catch {
          return unavailable<{ active: import("@/domain/focus").FocusSession | null; last7Days: { date: string; seconds: number }[] }>();
        }
      })(),
      (async (): Promise<OverviewSection<{ active: OverviewGoalPreview[] }>> => {
        try {
          const goals = await goalRepository.list(userId);
          const active = goals
            .filter((goal) => goal.status === "active")
            .sort((a, b) => {
              if (a.targetDate && b.targetDate) return a.targetDate.localeCompare(b.targetDate) || b.updatedAt.localeCompare(a.updatedAt);
              if (a.targetDate) return -1;
              if (b.targetDate) return 1;
              return b.updatedAt.localeCompare(a.updatedAt);
            })
            .slice(0, 3)
            .map((goal): OverviewGoalPreview => {
              const next = nextUncompletedMilestone(goal);
              return {
                id: goal.id,
                title: goal.title,
                progressPercent: goalProgressPercent(goal),
                progressText: goalProgressText(goal),
                milestonesDone: goal.milestones.filter((m) => m.completedAt).length,
                milestonesTotal: goal.milestones.length,
                nextMilestoneTitle: next?.title ?? null,
                nextMilestoneDueDate: next?.dueDate ?? null,
                targetDate: goal.targetDate,
              };
            });
          return { active };
        } catch {
          return unavailable<{ active: OverviewGoalPreview[] }>();
        }
      })(),
      (async (): Promise<OverviewSection<OverviewReadingSection>> => {
        try {
          const books = await workspaceRepository.listReadingBooks(userId);
          const book = books.find((candidate) => candidate.totalPages <= 0 || candidate.currentPage < candidate.totalPages) ?? null;
          if (!book) return { current: null };
          const lastSession = book.sessions.reduce<(typeof book.sessions)[number] | null>((latest, session) => {
            if (!latest) return session;
            if (session.date > latest.date) return session;
            if (session.date === latest.date && session.updatedAt > latest.updatedAt) return session;
            return latest;
          }, null);
          return {
            current: {
              id: book.id,
              title: book.title,
              author: book.author,
              currentPage: book.currentPage,
              totalPages: book.totalPages,
              progressPercent: book.totalPages > 0 ? Math.min(100, Math.round((book.currentPage / book.totalPages) * 100)) : null,
              lastSession: lastSession ? { date: lastSession.date, pagesRead: lastSession.pagesRead, minutes: lastSession.minutes } : null,
            },
          };
        } catch {
          return unavailable<OverviewReadingSection>();
        }
      })(),
      (async (): Promise<OverviewSection<OverviewPulseSection>> => {
        try {
          const from7 = addDays(date, -6);
          const prev7To = addDays(date, -7);
          const prev7From = addDays(date, -13);
          const from30 = addDays(date, -29);
          const yesterday = addDays(date, -1);
          const months = [...new Set([from30.slice(0, 7), date.slice(0, 7)])];

          const [habitsAll, schedules, exceptions, focusSessionsAll, books] = await Promise.all([
            workspaceRepository.listHabits(userId),
            workspaceRepository.listSchedules(userId),
            workspaceRepository.listExceptions(userId),
            focusRepository.list(userId, 200),
            workspaceRepository.listReadingBooks(userId),
          ]);
          const monthLogs = await Promise.all(months.map((month) => workspaceRepository.listLogs(userId, month)));
          const logs: HabitLog[] = monthLogs.flat();
          const logsByHabitDay = new Map<string, HabitLog[]>();
          for (const log of logs) {
            const key = `${log.habitId}|${log.date}`;
            const bucket = logsByHabitDay.get(key);
            if (bucket) bucket.push(log);
            else logsByHabitDay.set(key, [log]);
          }

          const active = habitsAll.filter((h) => h.isActive);
          let todayScheduled = 0;
          let todayCompleted = 0;
          let todayPartial = 0;
          const missedYesterday: OverviewPulseSection["missedYesterday"] = [];
          const streaks: OverviewPulseSection["streaks"] = [];

          for (const habit of active) {
            const opportunities30 = scheduledOpportunitiesForRange(schedules, exceptions, from30, date, habit.id);
            if (opportunities30.length === 0) continue;

            const todaySummary = summarizeOpportunities(logs, opportunities30.filter((o) => o.date === date));
            todayScheduled += todaySummary.scheduled;
            todayCompleted += todaySummary.completed;
            todayPartial += todaySummary.partial;

            const byDay = new Map<string, number[]>();
            for (const opportunity of opportunities30) {
              const bucket = byDay.get(opportunity.date);
              if (bucket) bucket.push(opportunity.occurrence);
              else byDay.set(opportunity.date, [opportunity.occurrence]);
            }
            const dayStatus = (day: string) =>
              habitDayStatus(byDay.get(day) ?? [], logsByHabitDay.get(`${habit.id}|${day}`) ?? []);

            if (byDay.has(yesterday)) {
              const status = dayStatus(yesterday);
              if (status !== 1 && status !== 0.5) missedYesterday.push({ habitId: habit.id, name: habit.name });
            }

            let streak = 0;
            for (const day of [...byDay.keys()].sort().reverse()) {
              const status = dayStatus(day);
              if (day === date && status !== 1 && status !== 0.5) continue;
              if (status === 1 || status === 0.5) streak += 1;
              else break;
            }
            if (streak >= 2) streaks.push({ habitId: habit.id, name: habit.name, currentStreakDays: streak });
          }

          const activeIds = new Set(active.map((habit) => habit.id));
          const activeSchedules = schedules.filter((schedule) => activeIds.has(schedule.habitId));
          const weekTotals = summarizeOpportunities(
            logs,
            scheduledOpportunitiesForRange(activeSchedules, exceptions, from7, date),
          );
          const prevTotals = summarizeOpportunities(
            logs,
            scheduledOpportunitiesForRange(activeSchedules, exceptions, prev7From, prev7To),
          );

          const windowStart = new Date(`${addDays(prev7From, -1)}T00:00:00.000Z`);
          const windowEnd = new Date(`${addDays(date, 1)}T23:59:59.999Z`);
          const [completedRows, dueRows] = await Promise.all([
            db
              .select({ completedAt: tasksSchema.completedAt })
              .from(tasksSchema)
              .where(
                and(
                  eq(tasksSchema.userId, userId),
                  eq(tasksSchema.status, "completed"),
                  gte(tasksSchema.completedAt, windowStart),
                  lte(tasksSchema.completedAt, windowEnd),
                ),
              ),
            db
              .select({ dueOn: tasksSchema.dueOn })
              .from(tasksSchema)
              .where(
                and(
                  eq(tasksSchema.userId, userId),
                  inArray(tasksSchema.status, ["pending", "in_progress"]),
                  isNull(tasksSchema.archivedAt),
                  lte(tasksSchema.dueOn, date),
                ),
              ),
          ]);

          let tasksCompletedToday = 0;
          let tasksCompleted7 = 0;
          for (const row of completedRows) {
            if (!row.completedAt) continue;
            const completedDay = dateInTimezone(row.completedAt, timezone);
            if (completedDay === date) tasksCompletedToday += 1;
            if (completedDay >= from7 && completedDay <= date) tasksCompleted7 += 1;
          }
          const overdueTaskCount = dueRows.filter((row) => row.dueOn != null && row.dueOn < date).length;

          const focusBuckets = focusSecondsByDay(focusSessionsAll, { endDate: date, timezone, now });
          const focusToday = focusBuckets.find((bucket) => bucket.date === date)?.seconds ?? 0;
          const focusWeek = focusBuckets.reduce((sum, bucket) => sum + bucket.seconds, 0);

          let readingPages = 0;
          let readingMinutes = 0;
          for (const book of books) {
            for (const session of book.sessions) {
              if (session.date >= from7 && session.date <= date) {
                readingPages += session.pagesRead;
                readingMinutes += session.minutes;
              }
            }
          }

          streaks.sort((a, b) => b.currentStreakDays - a.currentStreakDays || a.name.localeCompare(b.name));

          return {
            today: {
              habitsScheduled: todayScheduled,
              habitsCompleted: todayCompleted,
              habitsPartial: todayPartial,
              tasksCompleted: tasksCompletedToday,
              tasksDueOpen: dueRows.length,
              focusSeconds: focusToday,
            },
            last7Days: {
              from: from7,
              habitsScheduled: weekTotals.scheduled,
              habitsCompleted: weekTotals.completed,
              habitsPartial: weekTotals.partial,
              habitRatePercent: weekTotals.scheduled > 0 ? Math.round(weekTotals.completionRate * 100) : null,
              previousHabitRatePercent: prevTotals.scheduled > 0 ? Math.round(prevTotals.completionRate * 100) : null,
              tasksCompleted: tasksCompleted7,
              focusSeconds: focusWeek,
              readingPages,
              readingMinutes,
            },
            missedYesterday: missedYesterday.slice(0, 5),
            streaks: streaks.slice(0, 5),
            overdueTaskCount,
          };
        } catch {
          return unavailable<OverviewPulseSection>();
        }
      })(),
    ]);

    return { date, timezone, tasks: tasksSection, habits: habitsSection, planner: plannerSection, finance: financeSection, focus: focusSection, goals: goalsSection, reading: readingSection, pulse: pulseSection, generatedAt: now.toISOString() };
  }
}

export const overviewRepository = new OverviewRepository();
