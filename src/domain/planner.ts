import type { Task, TaskStatus } from "./tasks";
import type { Habit, HabitLog, HabitSchedule, ScheduleException } from "./types";
import { scheduledOpportunitiesForRange, summarizeOpportunities } from "./schedule";

export interface PlannerDateRange {
  from: string;
  to: string;
}

export interface CalendarEvent {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  location: string | null;
  startDate: string;
  endDate: string;
  startMinute: number | null;
  endMinute: number | null;
  isAllDay: boolean;
  timezone: string;
  color: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PlannerItem =
  | {
      kind: "task";
      key: `task:${string}`;
      id: string;
      taskId: string;
      title: string;
      date: string;
      startMinute: number | null;
      endMinute: number | null;
      isAllDay: boolean;
      status: TaskStatus;
      priority: Task["priority"];
      timezone: string;
    }
  | {
      kind: "event";
      key: `event:${string}`;
      id: string;
      eventId: string;
      title: string;
      description: string | null;
      location: string | null;
      date: string;
      startDate: string;
      endDate: string;
      startMinute: number | null;
      endMinute: number | null;
      isAllDay: boolean;
      timezone: string;
      color: string | null;
    }
  | {
      kind: "habit";
      key: `habit:${string}:${string}:${number}`;
      id: string;
      habitId: string;
      title: string;
      date: string;
      occurrence: number;
      startMinute: null;
      endMinute: null;
      isAllDay: boolean;
      status: 0 | 0.5 | 1;
      color: string;
    };

export interface PlannerOverlap {
  date: string;
  leftKey: string;
  rightKey: string;
}

export interface PlannerProjection {
  from: string;
  to: string;
  timezone: string;
  items: PlannerItem[];
  overlaps: PlannerOverlap[];
  counts: { tasks: number; events: number; habitProjections: number };
}

function isTimed(item: PlannerItem): item is PlannerItem & { startMinute: number; endMinute: number } {
  return !item.isAllDay && item.startMinute != null && item.endMinute != null;
}

export function projectPlannerItems(args: {
  from: string;
  to: string;
  timezone: string;
  tasks: Task[];
  events: CalendarEvent[];
  habits: Habit[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  logs: HabitLog[];
  includeCancelled?: boolean;
  includeHabits?: boolean;
}): PlannerProjection {
  const items: PlannerItem[] = [];

  for (const task of args.tasks) {
    if (task.archivedAt) continue;
    if (!task.scheduledOn) continue;
    if (task.scheduledOn < args.from || task.scheduledOn > args.to) continue;
    if (!args.includeCancelled && task.status === "cancelled") continue;
    items.push({
      kind: "task",
      key: `task:${task.id}`,
      id: task.id,
      taskId: task.id,
      title: task.title,
      date: task.scheduledOn,
      startMinute: task.startMinute,
      endMinute: task.endMinute,
      isAllDay: task.startMinute == null,
      status: task.status,
      priority: task.priority,
      timezone: task.timezone,
    });
  }

  for (const event of args.events) {
    if (event.archivedAt) continue;
    // expand all-day/multi-day by day within range
    const start = event.startDate < args.from ? args.from : event.startDate;
    const end = event.endDate > args.to ? args.to : event.endDate;
    let cursor = start;
    while (cursor <= end) {
      items.push({
        kind: "event",
        key: `event:${event.id}${event.startDate !== event.endDate ? `:${cursor}` : ""}`,
        id: event.id,
        eventId: event.id,
        title: event.title,
        description: event.description,
        location: event.location,
        date: cursor,
        startDate: event.startDate,
        endDate: event.endDate,
        startMinute: event.isAllDay ? null : event.startMinute,
        endMinute: event.isAllDay ? null : event.endMinute,
        isAllDay: event.isAllDay,
        timezone: event.timezone,
        color: event.color,
      });
      // increment date cursor
      const d = new Date(`${cursor}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      cursor = d.toISOString().slice(0, 10);
    }
  }

  if (args.includeHabits !== false) {
    const activeHabits = args.habits.filter((h) => h.isActive);
    for (const habit of activeHabits) {
      const opportunities = scheduledOpportunitiesForRange(args.schedules, args.exceptions, args.from, args.to, habit.id);
      for (const occ of opportunities) {
        const log = args.logs.find((l) => l.habitId === habit.id && l.date === occ.date && (l.occurrence ?? 1) === occ.occurrence);
        const status = (log?.status ?? 0) as 0 | 0.5 | 1;
        items.push({
          kind: "habit",
          key: `habit:${habit.id}:${occ.date}:${occ.occurrence}`,
          id: `${habit.id}:${occ.date}:${occ.occurrence}`,
          habitId: habit.id,
          title: habit.name,
          date: occ.date,
          occurrence: occ.occurrence,
          startMinute: null,
          endMinute: null,
          isAllDay: true,
          status,
          color: habit.color,
        });
      }
    }
  }

  items.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
    return (a.startMinute ?? 0) - (b.startMinute ?? 0) || a.title.localeCompare(b.title);
  });

  const overlaps: PlannerOverlap[] = [];
  const timed = items.filter(isTimed);
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i]!;
      const b = timed[j]!;
      if (a.date !== b.date) break;
      if (a.startMinute < b.endMinute && b.startMinute < a.endMinute) {
        overlaps.push({ date: a.date, leftKey: a.key, rightKey: b.key });
      }
    }
  }

  return {
    from: args.from,
    to: args.to,
    timezone: args.timezone,
    items,
    overlaps,
    counts: {
      tasks: items.filter((i) => i.kind === "task").length,
      events: items.filter((i) => i.kind === "event").length,
      habitProjections: items.filter((i) => i.kind === "habit").length,
    },
  };
}
