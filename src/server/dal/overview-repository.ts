import type { OverviewFinanceSection, OverviewGoalPreview, OverviewHabitsSection, OverviewPlannerSection, OverviewReadingSection, OverviewResponse, OverviewSection, OverviewTaskSection } from "@/domain/overview";
import { goalProgressPercent, goalProgressText, nextUncompletedMilestone } from "@/domain/goals";
import { focusSecondsByDay } from "@/domain/focus";
import { habitDayStatus, scheduledOpportunitiesForRange, summarizeOpportunities } from "@/domain/schedule";
import { financeRepository } from "@/server/dal/finance-repository";
import { focusRepository } from "@/server/dal/focus-repository";
import { goalRepository } from "@/server/dal/goal-repository";
import { plannerRepository } from "@/server/dal/planner-repository";
import { taskRepository } from "@/server/dal/task-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";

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

    const [tasksSection, habitsSection, plannerSection, financeSection, focusSection, goalsSection, readingSection] = await Promise.all([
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
    ]);

    return { date, timezone, tasks: tasksSection, habits: habitsSection, planner: plannerSection, finance: financeSection, focus: focusSection, goals: goalsSection, reading: readingSection, generatedAt: now.toISOString() };
  }
}

export const overviewRepository = new OverviewRepository();
