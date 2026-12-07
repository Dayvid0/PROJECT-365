import type { Task } from "./tasks";
import type { PlannerItem } from "./planner";
import type { FinanceSummary } from "./finance/types";

export interface OverviewTaskSection {
  today: Task[];
  overdue: Task[];
  completedToday: number;
}

export interface OverviewHabitsSection {
  scheduled: number;
  completed: number;
  partial: number;
}

export interface OverviewPlannerSection {
  today: PlannerItem[];
  next7Days: PlannerItem[];
}

export type OverviewSection<T> = T | { unavailable: true };

export interface OverviewFinanceSection {
  summary: FinanceSummary;
}

export interface OverviewResponse {
  date: string;
  timezone: string;
  tasks: OverviewSection<OverviewTaskSection>;
  habits: OverviewSection<OverviewHabitsSection>;
  planner: OverviewSection<OverviewPlannerSection>;
  finance: OverviewSection<OverviewFinanceSection>;
  generatedAt: string;
}
