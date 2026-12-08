import type { OverviewFinanceSection, OverviewResponse, OverviewSection, OverviewHabitsSection, OverviewPlannerSection, OverviewTaskSection } from "@/domain/overview";
import { scheduledOpportunitiesForRange, summarizeOpportunities } from "@/domain/schedule";
import { financeRepository } from "@/server/dal/finance-repository";
import { focusRepository } from "@/server/dal/focus-repository";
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

    const [tasksSection, habitsSection, plannerSection, financeSection, focusSection] = await Promise.all([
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
          for (const habit of active) {
            const opportunities = scheduledOpportunitiesForRange(schedules, exceptions, date, date, habit.id);
            const summary = summarizeOpportunities(logs, opportunities);
            scheduled += summary.scheduled;
            completed += summary.completed;
            partial += summary.partial;
          }
          return { scheduled, completed, partial };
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
      (async (): Promise<OverviewSection<{ active: import("@/domain/focus").FocusSession | null }>> => {
        try {
          const active = await focusRepository.getActive(userId);
          return { active };
        } catch {
          return unavailable<{ active: import("@/domain/focus").FocusSession | null }>();
        }
      })(),
    ]);

    return { date, timezone, tasks: tasksSection, habits: habitsSection, planner: plannerSection, finance: financeSection, focus: focusSection, generatedAt: new Date().toISOString() };
  }
}

export const overviewRepository = new OverviewRepository();
