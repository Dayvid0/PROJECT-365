import {
  TASK_ENERGIES,
  TASK_EVENT_KINDS,
  TASK_PRIORITIES,
  TASK_RECURRENCE_FREQUENCIES,
  TASK_STATUSES,
  TASK_TRANSITION_ACTIONS,
} from "@/lib/constants";
import { addDays, daysBetween, daysInMonth, formatDateKey, monthDayFor, parseDateKey, weekdayOf } from "./schedule";

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskEnergy = (typeof TASK_ENERGIES)[number];
export type TaskRecurrenceFrequency = (typeof TASK_RECURRENCE_FREQUENCIES)[number];
export type TaskEventKind = (typeof TASK_EVENT_KINDS)[number];
export type TaskTransitionAction = (typeof TASK_TRANSITION_ACTIONS)[number];

export type TaskBucket = "overdue" | "today" | "upcoming" | "unscheduled" | "completed";

export interface Task {
  id: string;
  userId: string;
  parentTaskId: string | null;
  title: string;
  notes: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  energy: TaskEnergy;
  dueOn: string | null;
  scheduledOn: string | null;
  startMinute: number | null;
  endMinute: number | null;
  timezone: string;
  recurrenceRuleId: string | null;
  occurrenceOn: string | null;
  tags: string[];
  position: number;
  completedAt: string | null;
  cancelledAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecurrenceRule {
  id: string;
  userId: string;
  title: string;
  notes: string | null;
  priority: TaskPriority;
  energy: TaskEnergy;
  startMinute: number | null;
  endMinute: number | null;
  timezone: string;
  dueOffsetDays: number | null;
  frequency: TaskRecurrenceFrequency;
  interval: number;
  weekdays: number[];
  dayOfMonth: number | null;
  startsOn: string;
  endsOn: string | null;
  maxOccurrences: number | null;
  tags: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaskEvent {
  id: string;
  userId: string;
  taskId: string;
  kind: TaskEventKind;
  fromValue: string | null;
  toValue: string | null;
  occurredAt: string;
  createdAt: string;
}

export interface SubtaskProgress {
  total: number;
  completed: number;
}

export interface TaskState {
  status: TaskStatus;
  completedAt: string | null;
  cancelledAt: string | null;
  archivedAt: string | null;
}

export const TASK_TITLE_MAX = 160;
export const TASK_NOTES_MAX = 4000;
export const TASK_TAG_MAX = 40;
export const TASK_TAGS_MAX = 12;
export const TASK_MAX_OCCURRENCES = 365;
export const TASK_RECURRENCE_HORIZON_MONTHS = 12;

export function normaliseTaskTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase();
    if (!tag) continue;
    if (tag.length > TASK_TAG_MAX) continue;
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= TASK_TAGS_MAX) break;
  }
  return out;
}

export function subtaskProgress(
  subtasks: readonly Pick<Task, "status" | "archivedAt">[]
): SubtaskProgress {
  const applicable = subtasks.filter((task) => task.archivedAt === null && task.status !== "cancelled");
  return {
    total: applicable.length,
    completed: applicable.filter((task) => task.status === "completed").length,
  };
}

export function isTaskTransitionAction(value: string): value is TaskTransitionAction {
  return (TASK_TRANSITION_ACTIONS as readonly string[]).includes(value);
}

function assertIsoTimestamp(value: string): string {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) throw new Error(`Invalid timestamp: ${value}`);
  return value;
}

export function applyTaskAction(task: TaskState, action: TaskTransitionAction, now: string): TaskState {
  const at = assertIsoTimestamp(now);
  switch (action) {
    case "start":
      if (task.status !== "pending") {
        throw new Error(`Cannot start a ${task.status} task.`);
      }
      return { ...task, status: "in_progress" };
    case "complete":
      if (task.status === "cancelled") {
        throw new Error("Cannot complete a cancelled task without restoring it first.");
      }
      if (task.status === "completed") {
        return { ...task, status: "completed", completedAt: task.completedAt ?? at, cancelledAt: null };
      }
      if (task.status !== "pending" && task.status !== "in_progress") {
        throw new Error(`Cannot complete a ${task.status} task.`);
      }
      return { ...task, status: "completed", completedAt: at, cancelledAt: null };
    case "reopen":
      if (task.status !== "completed") {
        throw new Error(`Cannot reopen a ${task.status} task.`);
      }
      return { ...task, status: "pending", completedAt: null, cancelledAt: null };
    case "cancel":
      if (task.status !== "pending" && task.status !== "in_progress") {
        throw new Error(`Cannot cancel a ${task.status} task.`);
      }
      return { ...task, status: "cancelled", cancelledAt: at, completedAt: null };
    case "restore":
      if (task.status !== "cancelled") {
        throw new Error(`Cannot restore a ${task.status} task.`);
      }
      return { ...task, status: "pending", cancelledAt: null, completedAt: null };
    case "archive":
      return { ...task, archivedAt: task.archivedAt ?? at };
    case "unarchive":
      return { ...task, archivedAt: null };
    default: {
      const exhaustive: never = action;
      throw new Error(`Unknown task action: ${String(exhaustive)}`);
    }
  }
}

export function classifyTaskBucket(
  task: Pick<Task, "status" | "dueOn" | "scheduledOn" | "archivedAt">,
  today: string
): TaskBucket {
  if (task.archivedAt !== null) return "completed"; // archived tasks are filtered out by callers; fallback.
  if (task.status === "completed") return "completed";
  if (task.status === "cancelled") return "completed";

  const relevant = task.scheduledOn ?? task.dueOn;
  if (relevant === null) return "unscheduled";
  if (relevant < today) return "overdue";
  if (relevant === today) return "today";
  return "upcoming";
}

export function isTaskOverdue(
  task: Pick<Task, "status" | "dueOn" | "scheduledOn" | "archivedAt">,
  today: string
): boolean {
  if (task.archivedAt !== null) return false;
  if (task.status === "completed" || task.status === "cancelled") return false;
  const relevant = task.dueOn ?? task.scheduledOn;
  return relevant !== null && relevant < today;
}

export interface TaskRecurrenceTemplate {
  frequency: TaskRecurrenceFrequency;
  interval: number;
  weekdays: number[];
  dayOfMonth: number | null;
  startsOn: string;
  endsOn: string | null;
  maxOccurrences: number | null;
}

export function addMonthsToDateKey(key: string, months: number): string {
  const { year, month, day } = parseDateKey(key);
  const totalMonths = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonthIndex = totalMonths % 12;
  const nextMonth = nextMonthIndex + 1;
  const clampedDay = monthDayFor(nextYear, nextMonth, day);
  return formatDateKey(nextYear, nextMonth, clampedDay);
}

function compareDateKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function startOfWeekSunday(key: string): string {
  return addDays(key, -weekdayOf(key));
}

export function generateTaskOccurrenceDates(
  rule: TaskRecurrenceTemplate,
  throughDate: string
): string[] {
  const interval = Math.max(1, Math.floor(rule.interval));
  const startsOn = rule.startsOn;
  parseDateKey(startsOn);
  parseDateKey(throughDate);

  const hardEnd = rule.endsOn && compareDateKeys(rule.endsOn, throughDate) < 0 ? rule.endsOn : throughDate;
  if (compareDateKeys(startsOn, hardEnd) > 0) return [];

  const max =
    rule.maxOccurrences == null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Math.min(TASK_MAX_OCCURRENCES, Math.floor(rule.maxOccurrences)));
  if (max === 0) return [];

  const out: string[] = [];
  const push = (date: string) => {
    if (compareDateKeys(date, startsOn) < 0) return;
    if (compareDateKeys(date, hardEnd) > 0) return;
    if (out.includes(date)) return;
    out.push(date);
  };

  if (rule.frequency === "daily") {
    let cursor = startsOn;
    // Guard against malformed huge ranges.
    for (let guard = 0; guard < 50000 && compareDateKeys(cursor, hardEnd) <= 0 && out.length < max; guard += 1) {
      push(cursor);
      cursor = addDays(cursor, interval);
    }
    return out.slice(0, max);
  }

  if (rule.frequency === "weekly") {
    const weekdays = [...new Set(rule.weekdays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b);
    if (weekdays.length === 0) return [];
    const anchorWeekStart = startOfWeekSunday(startsOn);
    let cursor = startsOn;
    for (let guard = 0; guard < 50000 && compareDateKeys(cursor, hardEnd) <= 0 && out.length < max; guard += 1) {
      const weekStart = startOfWeekSunday(cursor);
      const weekOffset = Math.floor(daysBetween(anchorWeekStart, weekStart) / 7);
      if (weekOffset % interval === 0 && weekdays.includes(weekdayOf(cursor))) {
        push(cursor);
      }
      cursor = addDays(cursor, 1);
    }
    return out.slice(0, max);
  }

  // monthly
  const preferredDay = rule.dayOfMonth ?? parseDateKey(startsOn).day;
  const start = parseDateKey(startsOn);
  const limit = parseDateKey(hardEnd);
  const startMonthIndex = start.year * 12 + (start.month - 1);
  const endMonthIndex = limit.year * 12 + (limit.month - 1);

  for (
    let monthIndex = startMonthIndex;
    monthIndex <= endMonthIndex && out.length < max;
    monthIndex += interval
  ) {
    const offset = monthIndex - startMonthIndex;
    if (offset % interval !== 0) continue;
    const year = Math.floor(monthIndex / 12);
    const month = (monthIndex % 12) + 1;
    const day = monthDayFor(year, month, preferredDay);
    const date = formatDateKey(year, month, day);
    if (compareDateKeys(date, startsOn) < 0) continue;
    if (compareDateKeys(date, hardEnd) > 0) continue;
    out.push(date);
  }
  return out.slice(0, max);
}

export function taskDueOnForOccurrence(occurrenceOn: string, dueOffsetDays: number | null): string | null {
  if (dueOffsetDays == null) return null;
  return addDays(occurrenceOn, dueOffsetDays);
}

export function subtaskParentError(args: {
  parentId: string;
  childId?: string | null;
  parentIsSubtask: boolean;
}): string | null {
  if (args.childId && args.childId === args.parentId) {
    return "A task cannot be its own parent.";
  }
  if (args.parentIsSubtask) {
    return "Subtasks can only be one level deep.";
  }
  return null;
}
