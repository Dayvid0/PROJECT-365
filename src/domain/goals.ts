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

/**
 * Authoritative progress percent for display: the manually recorded
 * current/target ratio when a target exists, otherwise the completed-milestone
 * fraction, otherwise null (no measurable progress — never a fabricated percent).
 * Linked tasks/habits never move this value; links are references only.
 */
export function goalProgressPercent(goal: Pick<Goal, "targetValue" | "currentValue" | "milestones">): number | null {
  if (goal.targetValue != null && goal.targetValue > 0) {
    return Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100));
  }
  if (goal.milestones.length > 0) {
    const done = goal.milestones.filter((m) => m.completedAt).length;
    return Math.round((done / goal.milestones.length) * 100);
  }
  return null;
}

/** The manually recorded "current/target unit" label shown next to progress. */
export function goalProgressText(goal: Pick<Goal, "targetValue" | "currentValue" | "unit">): string {
  if (goal.targetValue != null && goal.targetValue > 0) {
    return `${goal.currentValue}/${goal.targetValue}${goal.unit ? ` ${goal.unit}` : ""}`;
  }
  return `${goal.currentValue}${goal.unit ? ` ${goal.unit}` : ""}`;
}

/** The first not-yet-completed milestone in list order, if any. */
export function nextUncompletedMilestone(goal: Pick<Goal, "milestones">): GoalMilestone | null {
  return goal.milestones.find((m) => !m.completedAt) ?? null;
}
