import type { PlannerItem } from "@/domain/planner";

export const CALENDAR_PREVIEW_LIMIT = 3;

/** Presentation only: the planner projection remains the authoritative date list. */
export function plannerDayGroups(items: readonly PlannerItem[]) {
  const events: PlannerItem[] = [];
  const allDayTasks: PlannerItem[] = [];
  const scheduledTasks: PlannerItem[] = [];
  const habits: PlannerItem[] = [];
  for (const item of items) {
    if (item.kind === "event") events.push(item);
    else if (item.kind === "habit") habits.push(item);
    else if (item.isAllDay || item.startMinute == null) allDayTasks.push(item);
    else scheduledTasks.push(item);
  }
  return { events, allDayTasks, scheduledTasks, habits };
}
