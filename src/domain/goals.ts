export const GOAL_STATUSES = ["active", "completed", "archived"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];
export const GOAL_LINK_TYPES = ["habit", "task", "finance", "journal"] as const;
export type GoalLinkType = (typeof GOAL_LINK_TYPES)[number];

export interface GoalMilestone {
  id: string; goalId: string; title: string; dueDate: string | null; completedAt: string | null; position: number;
}
export interface GoalLink {
  id: string; goalId: string; entityType: GoalLinkType; entityId: string; label: string | null;
}
export interface GoalProgressEntry {
  id: string; goalId: string; value: number; note: string | null; recordedOn: string; createdAt: string;
}
export interface Goal {
  id: string; userId: string; title: string; description: string | null;
  targetValue: number | null; currentValue: number; unit: string | null;
  status: GoalStatus; startDate: string | null; targetDate: string | null; completedAt: string | null; reviewNote: string | null;
  createdAt: string; updatedAt: string;
  milestones: GoalMilestone[]; links: GoalLink[]; progressHistory: GoalProgressEntry[];
}
