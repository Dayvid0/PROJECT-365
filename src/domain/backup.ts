import { z } from "zod";
import {
  CADENCE_KINDS,
  CHECKIN_SOURCES,
  HABIT_CATEGORIES,
  HABIT_KINDS,
  SCHEDULE_EXCEPTION_KINDS,
  STREAK_POLICIES,
  TASK_ENERGIES,
  TASK_EVENT_KINDS,
  TASK_PRIORITIES,
  TASK_RECURRENCE_FREQUENCIES,
  TASK_STATUSES,
} from "@/lib/constants";
import { financeBackupSchema, validateFinanceBackupIntegrity, type FinanceBackupInput } from "./finance/backup";
import type {
  Habit,
  HabitLog,
  HabitReminder,
  HabitSchedule,
  ScheduleException,
  UserProfile,
} from "./types";

export const WORKSPACE_BACKUP_FORMAT = "project365-workspace";
export const WORKSPACE_BACKUP_VERSION = 3;

export interface WorkspaceWeeklyNote {
  weekStart: string;
  note: string | null;
  updatedAt: string;
}

export interface WorkspaceTaskBackup {
  id: string;
  parentTaskId: string | null;
  title: string;
  notes: string | null;
  status: (typeof TASK_STATUSES)[number];
  priority: (typeof TASK_PRIORITIES)[number];
  energy: (typeof TASK_ENERGIES)[number];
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

export interface WorkspaceTaskRecurrenceRuleBackup {
  id: string;
  title: string;
  notes: string | null;
  priority: (typeof TASK_PRIORITIES)[number];
  energy: (typeof TASK_ENERGIES)[number];
  startMinute: number | null;
  endMinute: number | null;
  timezone: string;
  dueOffsetDays: number | null;
  frequency: (typeof TASK_RECURRENCE_FREQUENCIES)[number];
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

export interface WorkspaceTaskEventBackup {
  id: string;
  taskId: string;
  kind: (typeof TASK_EVENT_KINDS)[number];
  fromValue: string | null;
  toValue: string | null;
  occurredAt: string;
  createdAt: string;
}

export interface WorkspaceCalendarEventBackup {
  id: string;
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

export interface WorkspaceBackup {
  format: typeof WORKSPACE_BACKUP_FORMAT;
  version: typeof WORKSPACE_BACKUP_VERSION;
  exportedAt: string;
  profile: Pick<
    UserProfile,
    | "timezone"
    | "streakPolicy"
    | "notificationTime"
    | "remindersEnabled"
    | "quietHoursStart"
    | "quietHoursEnd"
    | "dailyReflectionEnabled"
    | "weekStartsOn"
  >;
  habits: Habit[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  logs: HabitLog[];
  reminders: HabitReminder[];
  /** Private reflections only; never part of a share grant. */
  weeklyNotes: WorkspaceWeeklyNote[];
  /** Private finance records. Null means an older backup without finance data. */
  finance: FinanceBackupInput | null;
  /** Phase 1 task/planner records. Absent in older backups. */
  taskRecurrenceRules?: WorkspaceTaskRecurrenceRuleBackup[];
  tasks?: WorkspaceTaskBackup[];
  taskEvents?: WorkspaceTaskEventBackup[];
  calendarEvents?: WorkspaceCalendarEventBackup[];
  journalEntries?: WorkspaceJournalEntryBackup[];
  goals?: WorkspaceGoalBackup[];
  goalMilestones?: WorkspaceGoalMilestoneBackup[];
  goalLinks?: WorkspaceGoalLinkBackup[];
  goalProgressEntries?: WorkspaceGoalProgressBackup[];
  focusSessions?: WorkspaceFocusSessionBackup[];
}

export interface WorkspaceJournalEntryBackup {
  id: string;
  entryDate: string;
  title: string | null;
  body: string;
  tags: string[];
  source: "manual" | "weekly_review";
  sourceWeekStart: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceGoalBackup {
  id: string;
  title: string;
  description: string | null;
  targetValue: number | null;
  currentValue: number;
  unit: string | null;
  status: "active" | "completed" | "archived";
  startDate: string | null;
  targetDate: string | null;
  completedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface WorkspaceGoalMilestoneBackup {
  id: string;
  goalId: string;
  title: string;
  dueDate: string | null;
  completedAt: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}
export interface WorkspaceGoalLinkBackup {
  id: string;
  goalId: string;
  entityType: "habit" | "task" | "finance" | "journal";
  entityId: string;
  label: string | null;
  createdAt: string;
}
export interface WorkspaceGoalProgressBackup {
  id: string;
  goalId: string;
  value: number;
  note: string | null;
  recordedOn: string;
  createdAt: string;
}

export interface WorkspaceFocusSessionBackup {
  id: string;
  status: "running" | "paused" | "completed" | "cancelled";
  kind: "focus" | "break";
  label: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  linkedEntityType: "task" | "habit" | "goal" | null;
  linkedEntityId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export function buildWorkspaceBackup(input: {
  profile: UserProfile;
  habits: Habit[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  logs: HabitLog[];
  reminders: HabitReminder[];
  weeklyNotes: WorkspaceWeeklyNote[];
  finance?: FinanceBackupInput | null;
  taskRecurrenceRules?: WorkspaceTaskRecurrenceRuleBackup[];
  tasks?: WorkspaceTaskBackup[];
  taskEvents?: WorkspaceTaskEventBackup[];
  calendarEvents?: WorkspaceCalendarEventBackup[];
  journalEntries?: WorkspaceJournalEntryBackup[];
  goals?: WorkspaceGoalBackup[];
  goalMilestones?: WorkspaceGoalMilestoneBackup[];
  goalLinks?: WorkspaceGoalLinkBackup[];
  goalProgressEntries?: WorkspaceGoalProgressBackup[];
  focusSessions?: WorkspaceFocusSessionBackup[];
}): WorkspaceBackup {
  return {
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    profile: {
      timezone: input.profile.timezone,
      streakPolicy: input.profile.streakPolicy,
      notificationTime: input.profile.notificationTime,
      remindersEnabled: input.profile.remindersEnabled,
      quietHoursStart: input.profile.quietHoursStart,
      quietHoursEnd: input.profile.quietHoursEnd,
      dailyReflectionEnabled: input.profile.dailyReflectionEnabled,
      weekStartsOn: input.profile.weekStartsOn,
    },
    habits: input.habits,
    schedules: input.schedules,
    exceptions: input.exceptions,
    logs: input.logs,
    reminders: input.reminders,
    weeklyNotes: input.weeklyNotes,
    finance: input.finance ?? null,
    taskRecurrenceRules: input.taskRecurrenceRules ?? [],
    tasks: input.tasks ?? [],
    taskEvents: input.taskEvents ?? [],
    calendarEvents: input.calendarEvents ?? [],
    journalEntries: input.journalEntries ?? [],
    goals: input.goals ?? [],
    goalMilestones: input.goalMilestones ?? [],
    goalLinks: input.goalLinks ?? [],
    goalProgressEntries: input.goalProgressEntries ?? [],
    focusSessions: input.focusSessions ?? [],
  };
}

const isoSchema = z.string().datetime({ offset: true });
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekdaysSchema = z.array(z.number().int().min(0).max(6)).max(7).default([]);

const taskStatusSchema = z.enum(TASK_STATUSES);
const taskPrioritySchema = z.enum(TASK_PRIORITIES);
const taskEnergySchema = z.enum(TASK_ENERGIES);
const taskRecurrenceFrequencySchema = z.enum(TASK_RECURRENCE_FREQUENCIES);
const taskEventKindSchema = z.enum(TASK_EVENT_KINDS);
const minuteSchema = z.number().int().min(0).max(1439).nullable().default(null);

const taskRecurrenceRuleBackupSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(160),
  notes: z.string().max(4000).nullable().default(null),
  priority: taskPrioritySchema.default("medium"),
  energy: taskEnergySchema.default("medium"),
  startMinute: minuteSchema,
  endMinute: minuteSchema,
  timezone: z.string().min(1).max(120).default("UTC"),
  dueOffsetDays: z.number().int().min(-3650).max(3650).nullable().default(null),
  frequency: taskRecurrenceFrequencySchema,
  interval: z.number().int().min(1).max(365).default(1),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  dayOfMonth: z.number().int().min(1).max(31).nullable().default(null),
  startsOn: dateSchema,
  endsOn: dateSchema.nullable().default(null),
  maxOccurrences: z.number().int().min(1).max(365).nullable().default(null),
  tags: z.array(z.string().min(1).max(40)).max(12).default([]),
  isActive: z.boolean().default(true),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});

const taskBackupSchema = z.object({
  id: z.string().min(1),
  parentTaskId: z.string().min(1).nullable().default(null),
  title: z.string().min(1).max(160),
  notes: z.string().max(4000).nullable().default(null),
  status: taskStatusSchema.default("pending"),
  priority: taskPrioritySchema.default("medium"),
  energy: taskEnergySchema.default("medium"),
  dueOn: dateSchema.nullable().default(null),
  scheduledOn: dateSchema.nullable().default(null),
  startMinute: minuteSchema,
  endMinute: minuteSchema,
  timezone: z.string().min(1).max(120).default("UTC"),
  recurrenceRuleId: z.string().min(1).nullable().default(null),
  occurrenceOn: dateSchema.nullable().default(null),
  tags: z.array(z.string().min(1).max(40)).max(12).default([]),
  position: z.number().int().default(0),
  completedAt: isoSchema.nullable().default(null),
  cancelledAt: isoSchema.nullable().default(null),
  archivedAt: isoSchema.nullable().default(null),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});

const taskEventBackupSchema = z.object({
  id: z.string().min(1),
  taskId: z.string().min(1),
  kind: taskEventKindSchema,
  fromValue: z.string().nullable().default(null),
  toValue: z.string().nullable().default(null),
  occurredAt: isoSchema,
  createdAt: isoSchema,
});

const calendarEventBackupSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(160),
  description: z.string().max(2000).nullable().default(null),
  location: z.string().max(200).nullable().default(null),
  startDate: dateSchema,
  endDate: dateSchema,
  startMinute: minuteSchema,
  endMinute: minuteSchema,
  isAllDay: z.boolean().default(false),
  timezone: z.string().min(1).max(120).default("UTC"),
  color: z.string().max(32).nullable().default(null),
  archivedAt: isoSchema.nullable().default(null),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});

const goalBackupSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(160),
  description: z.string().max(2000).nullable().default(null),
  targetValue: z.number().int().min(0).max(100000000).nullable().default(null),
  currentValue: z.number().int().min(0).max(100000000).default(0),
  unit: z.string().max(40).nullable().default(null),
  status: z.enum(["active","completed","archived"]).default("active"),
  startDate: dateSchema.nullable().default(null),
  targetDate: dateSchema.nullable().default(null),
  completedAt: isoSchema.nullable().default(null),
  reviewNote: z.string().max(2000).nullable().default(null),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});
const goalMilestoneBackupSchema = z.object({
  id: z.string().min(1),
  goalId: z.string().min(1),
  title: z.string().min(1).max(160),
  dueDate: dateSchema.nullable().default(null),
  completedAt: isoSchema.nullable().default(null),
  position: z.number().int().default(0),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});
const goalLinkBackupSchema = z.object({
  id: z.string().min(1),
  goalId: z.string().min(1),
  entityType: z.enum(["habit","task","finance","journal"]),
  entityId: z.string().min(1).max(128),
  label: z.string().max(160).nullable().default(null),
  createdAt: isoSchema,
});
const goalProgressBackupSchema = z.object({
  id: z.string().min(1),
  goalId: z.string().min(1),
  value: z.number().int().min(0).max(100000000),
  note: z.string().max(500).nullable().default(null),
  recordedOn: dateSchema,
  createdAt: isoSchema,
});
const focusSessionBackupSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["running","paused","completed","cancelled"]),
  kind: z.enum(["focus","break"]).default("focus"),
  label: z.string().max(160).nullable().default(null),
  startedAt: isoSchema,
  endedAt: isoSchema.nullable().default(null),
  durationSeconds: z.number().int().min(0).default(0),
  linkedEntityType: z.enum(["task","habit","goal"]).nullable().default(null),
  linkedEntityId: z.string().min(1).max(128).nullable().default(null),
  note: z.string().max(2000).nullable().default(null),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});

export const workspaceBackupSchema = z.object({
  format: z.literal(WORKSPACE_BACKUP_FORMAT),
  version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  exportedAt: isoSchema,
  profile: z.object({
    timezone: z.string().min(1).max(120),
    streakPolicy: z.enum(STREAK_POLICIES),
    notificationTime: timeSchema,
    // Defaults keep backups exported before these fields existed restorable.
    remindersEnabled: z.boolean().default(false),
    quietHoursStart: timeSchema.default("22:00"),
    quietHoursEnd: timeSchema.default("07:00"),
    dailyReflectionEnabled: z.boolean().default(true),
    weekStartsOn: z.union([z.literal(0), z.literal(1)]).default(1),
  }),
  habits: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1).max(120),
    description: z.string().nullable().default(null),
    category: z.enum(HABIT_CATEGORIES),
    order: z.number().int().min(0).max(100_000),
    isActive: z.boolean(),
    createdAt: isoSchema,
    color: z.string().min(1),
    kind: z.enum(HABIT_KINDS),
    targetValue: z.number().positive().nullable().default(null),
    unit: z.string().nullable().default(null),
    targetDurationSeconds: z.number().int().positive().nullable().default(null),
  })),
  schedules: z.array(z.object({
    id: z.string().min(1),
    habitId: z.string().min(1),
    version: z.number().int().min(1),
    effectiveFrom: dateSchema,
    effectiveTo: dateSchema.nullable().default(null),
    cadence: z.enum(CADENCE_KINDS),
    weekdays: weekdaysSchema,
    timesPerWeek: z.number().int().min(1).max(7).nullable().default(null),
    intervalDays: z.number().int().min(1).nullable().default(null),
    monthDay: z.number().int().min(1).max(31).nullable().default(null),
    timesPerDay: z.number().int().min(1).max(12).default(1),
    targetValue: z.number().nullable().default(null),
    unit: z.string().nullable().default(null),
    targetDurationSeconds: z.number().int().nullable().default(null),
    dayStartMinute: z.number().int().min(0).max(1439).default(0),
    timezone: z.string().min(1),
    anchorDate: dateSchema,
    createdAt: isoSchema,
  })),
  exceptions: z.array(z.object({
    id: z.string().min(1),
    habitId: z.string().min(1),
    startDate: dateSchema,
    endDate: dateSchema,
    kind: z.enum(SCHEDULE_EXCEPTION_KINDS),
    reason: z.string().nullable().default(null),
    createdAt: isoSchema,
  })),
  logs: z.array(z.object({
    habitId: z.string().min(1),
    date: dateSchema,
    status: z.union([z.literal(0), z.literal(0.5), z.literal(1)]),
    updatedAt: isoSchema,
    occurrence: z.number().int().min(1).max(100).default(1),
    value: z.number().min(0).nullable().default(null),
    unit: z.string().nullable().default(null),
    note: z.string().nullable().default(null),
    source: z.enum(CHECKIN_SOURCES).default("manual"),
    startedAt: isoSchema.nullable().default(null),
    endedAt: isoSchema.nullable().default(null),
    createdAt: isoSchema.optional(),
    editedAt: isoSchema.nullable().default(null),
  })),
  reminders: z.array(z.object({
    id: z.string().min(1),
    habitId: z.string().min(1),
    enabled: z.boolean(),
    time: timeSchema,
    weekdays: weekdaysSchema,
    snoozeMinutes: z.number().int().min(0).max(240).default(10),
    stopAfterCompletion: z.boolean().default(true),
    createdAt: isoSchema,
  })),
  weeklyNotes: z.array(z.object({
    weekStart: dateSchema,
    note: z.string().nullable().default(null),
    updatedAt: isoSchema,
  })).default([]),
  finance: financeBackupSchema.nullable().default(null),
  taskRecurrenceRules: z.array(taskRecurrenceRuleBackupSchema).optional(),
  tasks: z.array(taskBackupSchema).optional(),
  taskEvents: z.array(taskEventBackupSchema).optional(),
  calendarEvents: z.array(calendarEventBackupSchema).optional(),
  journalEntries: z.array(z.object({
    id: z.string().min(1),
    entryDate: dateSchema,
    title: z.string().max(160).nullable().default(null),
    body: z.string().max(12000).default(""),
    tags: z.array(z.string().min(1).max(40)).max(12).default([]),
    source: z.enum(["manual","weekly_review"]).default("manual"),
    sourceWeekStart: dateSchema.nullable().default(null),
    createdAt: isoSchema,
    updatedAt: isoSchema,
  })).optional(),
  goals: z.array(goalBackupSchema).optional(),
  goalMilestones: z.array(goalMilestoneBackupSchema).optional(),
  goalLinks: z.array(goalLinkBackupSchema).optional(),
  goalProgressEntries: z.array(goalProgressBackupSchema).optional(),
  focusSessions: z.array(focusSessionBackupSchema).optional(),
});

export type WorkspaceBackupInput = z.infer<typeof workspaceBackupSchema>;

/**
 * Referential checks that a transaction cannot describe in a user-facing way.
 * Returned messages are safe to show directly in the restore dialog.
 */
export function validateBackupIntegrity(backup: WorkspaceBackupInput): string[] {
  const issues: string[] = [];
  const habitIds = new Set<string>();
  for (const habit of backup.habits) {
    if (habitIds.has(habit.id)) {
      issues.push("Backup contains duplicate habit ids.");
      break;
    }
    habitIds.add(habit.id);
  }

  const collections: Array<[string, Array<{ habitId: string }>]> = [
    ["schedules", backup.schedules],
    ["exceptions", backup.exceptions],
    ["logs", backup.logs],
    ["reminders", backup.reminders],
  ];
  for (const [label, items] of collections) {
    if (items.some((item) => !habitIds.has(item.habitId))) {
      issues.push(`Backup contains a ${label} record for an unknown habit.`);
    }
  }

  const scheduleKeys = new Set<string>();
  for (const item of backup.schedules) {
    const key = `${item.habitId}:${item.version}`;
    if (scheduleKeys.has(key)) {
      issues.push("Backup contains duplicate schedule versions for a habit.");
      break;
    }
    scheduleKeys.add(key);
  }

  const reminderHabits = new Set<string>();
  for (const item of backup.reminders) {
    if (reminderHabits.has(item.habitId)) {
      issues.push("Backup contains more than one reminder for a habit.");
      break;
    }
    reminderHabits.add(item.habitId);
  }

  const logKeys = new Set<string>();
  for (const item of backup.logs) {
    const key = `${item.habitId}:${item.date}:${item.occurrence ?? 1}`;
    if (logKeys.has(key)) {
      issues.push("Backup contains duplicate check-ins for a habit and date.");
      break;
    }
    logKeys.add(key);
  }

  const weeks = new Set<string>();
  for (const item of backup.weeklyNotes) {
    if (weeks.has(item.weekStart)) {
      issues.push("Backup contains duplicate weekly reflections.");
      break;
    }
    weeks.add(item.weekStart);
  }
  if (backup.finance) {
    issues.push(...validateFinanceBackupIntegrity(backup.finance));
  }

  const ruleIds = new Set<string>();
  for (const rule of backup.taskRecurrenceRules ?? []) {
    if (ruleIds.has(rule.id)) { issues.push("Backup contains duplicate task recurrence rule ids."); break; }
    ruleIds.add(rule.id);
  }

  const taskIds = new Set<string>();
  for (const task of backup.tasks ?? []) {
    if (taskIds.has(task.id)) { issues.push("Backup contains duplicate task ids."); break; }
    taskIds.add(task.id);
  }
  for (const task of backup.tasks ?? []) {
    if (task.parentTaskId && !taskIds.has(task.parentTaskId)) {
      issues.push("Backup contains a task with an unknown parent task.");
      break;
    }
    if (task.parentTaskId && task.parentTaskId === task.id) {
      issues.push("Backup contains a task that references itself as parent.");
      break;
    }
    if (task.recurrenceRuleId && !ruleIds.has(task.recurrenceRuleId)) {
      issues.push("Backup contains a task with an unknown recurrence rule.");
      break;
    }
  }
  // one-level depth check
  const taskById = new Map((backup.tasks ?? []).map((task) => [task.id, task]));
  for (const task of backup.tasks ?? []) {
    if (task.parentTaskId) {
      const parent = taskById.get(task.parentTaskId);
      if (parent?.parentTaskId) {
        issues.push("Backup contains nested subtasks deeper than one level.");
        break;
      }
    }
  }

  const taskEventIds = new Set<string>();
  for (const event of backup.taskEvents ?? []) {
    if (taskEventIds.has(event.id)) { issues.push("Backup contains duplicate task event ids."); break; }
    taskEventIds.add(event.id);
    if (!taskIds.has(event.taskId)) {
      issues.push("Backup contains a task event for an unknown task.");
      break;
    }
  }

  const eventIds = new Set<string>();
  for (const event of backup.calendarEvents ?? []) {
    if (eventIds.has(event.id)) { issues.push("Backup contains duplicate calendar event ids."); break; }
    eventIds.add(event.id);
  }

  const journalIds = new Set<string>();
  for (const entry of backup.journalEntries ?? []) {
    if (journalIds.has(entry.id)) { issues.push("Backup contains duplicate journal entry ids."); break; }
    journalIds.add(entry.id);
  }

  const goalIds = new Set<string>();
  for (const goal of backup.goals ?? []) {
    if (goalIds.has(goal.id)) { issues.push("Backup contains duplicate goal ids."); break; }
    goalIds.add(goal.id);
  }
  const milestoneIds = new Set<string>();
  for (const m of backup.goalMilestones ?? []) {
    if (milestoneIds.has(m.id)) { issues.push("Backup contains duplicate goal milestone ids."); break; }
    milestoneIds.add(m.id);
    if (!goalIds.has(m.goalId)) { issues.push("Backup contains a goal milestone for an unknown goal."); break; }
  }
  const progressIds = new Set<string>();
  for (const p of backup.goalProgressEntries ?? []) {
    if (progressIds.has(p.id)) { issues.push("Backup contains duplicate goal progress ids."); break; }
    progressIds.add(p.id);
    if (!goalIds.has(p.goalId)) { issues.push("Backup contains goal progress for an unknown goal."); break; }
  }
  const linkIds = new Set<string>();
  for (const l of backup.goalLinks ?? []) {
    if (linkIds.has(l.id)) { issues.push("Backup contains duplicate goal link ids."); break; }
    linkIds.add(l.id);
    if (!goalIds.has(l.goalId)) { issues.push("Backup contains a goal link for an unknown goal."); break; }
    // Validate references when the referenced section is present in this backup.
    if (l.entityType === "habit" && !habitIds.has(l.entityId)) { issues.push("Backup contains a goal link to an unknown habit."); break; }
    if (l.entityType === "task" && backup.tasks !== undefined && !taskIds.has(l.entityId)) { issues.push("Backup contains a goal link to an unknown task."); break; }
    if (l.entityType === "journal" && backup.journalEntries !== undefined && !journalIds.has(l.entityId)) { issues.push("Backup contains a goal link to an unknown journal entry."); break; }
    // finance links are validated as non-empty by schema; finance IDs are internal to finance backup.
  }

  const focusIds = new Set<string>();
  for (const s of backup.focusSessions ?? []) {
    if (focusIds.has(s.id)) { issues.push("Backup contains duplicate focus session ids."); break; }
    focusIds.add(s.id);
    if ((s.linkedEntityType && !s.linkedEntityId) || (!s.linkedEntityType && s.linkedEntityId)) {
      issues.push("Backup contains a focus session with an invalid link."); break;
    }
    if (s.linkedEntityType === "habit" && s.linkedEntityId && !habitIds.has(s.linkedEntityId)) { issues.push("Backup contains a focus session linked to an unknown habit."); break; }
    if (s.linkedEntityType === "task" && backup.tasks !== undefined && s.linkedEntityId && !taskIds.has(s.linkedEntityId)) { issues.push("Backup contains a focus session linked to an unknown task."); break; }
    if (s.linkedEntityType === "goal" && backup.goals !== undefined && s.linkedEntityId && !goalIds.has(s.linkedEntityId)) { issues.push("Backup contains a focus session linked to an unknown goal."); break; }
  }

  return issues;
}
