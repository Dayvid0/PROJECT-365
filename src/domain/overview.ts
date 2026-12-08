import type { Task } from "./tasks";
import type { PlannerItem } from "./planner";
import type { FinanceSummary } from "./finance/types";
import type { FocusSession } from "./focus";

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

export interface OverviewFocusSection {
  active: FocusSession | null;
}

export interface OverviewResponse {
  date: string;
  timezone: string;
  tasks: OverviewSection<OverviewTaskSection>;
  habits: OverviewSection<OverviewHabitsSection>;
  planner: OverviewSection<OverviewPlannerSection>;
  finance: OverviewSection<OverviewFinanceSection>;
  focus: OverviewSection<OverviewFocusSection>;
  generatedAt: string;
}
