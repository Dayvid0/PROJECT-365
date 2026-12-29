import type {
  Habit,
  HabitLog,
  HabitSchedule,
  ProgressSummary,
  ScheduleException,
  WeeklyContextNote,
  WeeklyHabitReview,
  WeeklyReview,
} from "./types";
import { scheduledOpportunitiesForRange, summarizeOpportunities } from "./schedule";

const MAX_CONTEXT_NOTES = 8;

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Week starts on Monday. Date strings are calendar dates, so arithmetic stays UTC-based. */
export function weekStartFor(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const daysSinceMonday = (day + 6) % 7;
  return shiftDate(date, -daysSinceMonday);
}

export function shiftWeekStart(weekStart: string, weeks: number): string {
  return shiftDate(weekStart, weeks * 7);
}

export function weekEndFor(weekStart: string): string {
  return shiftDate(weekStart, 6);
}

export const WEEKLY_REVIEW_LOOKBACK_WEEKS = 52;

/** Current Monday plus the previous `lookbackWeeks` Mondays, newest first. */
export function recentWeeklyReviewWeekStarts(
  currentWeekStart: string,
  lookbackWeeks: number = WEEKLY_REVIEW_LOOKBACK_WEEKS,
): string[] {
  const normalized = weekStartFor(currentWeekStart);
  const safeLookback = Math.max(0, Math.trunc(lookbackWeeks));
  return Array.from({ length: safeLookback + 1 }, (_, offset) =>
    shiftWeekStart(normalized, -offset),
  );
}

export interface WeeklyReviewWeek {
  weekStart: string;
  hasNote: boolean;
}

function percentText(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

function deltaText(delta: number | null): string {
  if (delta === null) return "No prior schedule to compare";
  const rounded = Math.round(delta);
  if (rounded === 0) return "Same as last week";
  return `${rounded > 0 ? "+" : ""}${rounded} pts vs last week`;
}

function summaryText(summary: ProgressSummary): string {
  return `${percentText(summary.completionRate)} completion (${summary.completed} done, ${summary.partial} partial, ${summary.missed} not checked in of ${summary.scheduled} scheduled)`;
}

/**
 * Deterministic plain-text snapshot of a weekly review. The import preview and
 * the frozen journal copy are built from this exact string.
 */
export function formatWeeklyReviewSnapshot(review: WeeklyReview): string {
  const lines: string[] = [
    `Weekly review — week of ${review.weekStart}`,
    `Week: ${review.weekStart} to ${review.weekEnd}`,
    `Compared with: ${review.previousWeekStart} to ${review.previousWeekEnd}`,
    `Generated at: ${review.generatedAt}`,
    "",
    "Overview",
    `- This week: ${summaryText(review.current)}`,
    `- Previous week: ${summaryText(review.previous)}`,
    `- Change: ${deltaText(review.delta)}`,
    "",
    "By habit",
  ];

  if (review.habits.length === 0) {
    lines.push("- No scheduled habits in this week.");
  } else {
    for (const habit of review.habits) {
      lines.push(
        `- ${habit.name}: ${summaryText(habit.current)}; previous week: ${summaryText(habit.previous)}; ${deltaText(habit.delta)}`,
      );
    }
  }

  lines.push("", "Context from check-ins");
  if (review.contextNotes.length === 0) {
    lines.push("- No notes attached this week.");
  } else {
    for (const note of review.contextNotes) {
      lines.push(
        `- ${note.habitName ?? "Archived habit"} · ${note.date}: ${note.note}`,
      );
    }
  }

  lines.push("", "Saved note");
  const note = review.note?.trim();
  lines.push(note ? note : "No saved note for this week.");

  return lines.join("\n");
}

function rateChange(current: ProgressSummary, previous: ProgressSummary): number | null {
  if (previous.scheduled === 0) return null;
  return (current.completionRate - previous.completionRate) * 100;
}

const PLAN_FIT_LOW_RATE = 0.5;

/**
 * Self-referential plan-fit signal: a habit is a candidate only when both this
 * week and the prior week stayed below half of its own scheduled opportunities.
 * The UI only offers an edit; it never changes a target automatically.
 */
export function planFitHabitIds(review: WeeklyReview): string[] {
  return review.habits
    .filter((habit) =>
      habit.current.scheduled > 0 &&
      habit.previous.scheduled > 0 &&
      habit.current.completionRate < PLAN_FIT_LOW_RATE &&
      habit.previous.completionRate < PLAN_FIT_LOW_RATE
    )
    .map((habit) => habit.habitId);
}

function contextNotesFor(
  logs: HabitLog[],
  habits: Habit[],
  start: string,
  end: string
): WeeklyContextNote[] {
  const names = new Map(habits.map((habit) => [habit.id, habit.name]));
  const latestByDay = new Map<string, HabitLog>();

  for (const log of logs) {
    if (log.date < start || log.date > end || !log.note?.trim()) continue;
    const key = `${log.habitId}|${log.date}`;
    const existing = latestByDay.get(key);
    const stamp = log.updatedAt ?? log.createdAt ?? "";
    const existingStamp = existing?.updatedAt ?? existing?.createdAt ?? "";
    if (!existing || stamp > existingStamp) latestByDay.set(key, log);
  }

  return [...latestByDay.values()]
    .sort((a, b) => b.date.localeCompare(a.date) || a.habitId.localeCompare(b.habitId))
    .slice(0, MAX_CONTEXT_NOTES)
    .map((log) => ({
      habitId: log.habitId,
      habitName: names.get(log.habitId) ?? null,
      date: log.date,
      note: log.note!.trim(),
    }));
}

/**
 * Pure, private weekly review. Skips and planned breaks are already excluded by
 * schedule expansion; every comparison is against the same user's prior week.
 */
export function buildWeeklyReview(input: {
  weekStart: string;
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  note?: string | null;
  now?: Date;
}): WeeklyReview {
  const weekStart = weekStartFor(input.weekStart);
  const weekEnd = weekEndFor(weekStart);
  const previousWeekStart = shiftDate(weekStart, -7);
  const previousWeekEnd = shiftDate(weekStart, -1);

  const currentLogs = input.logs.filter(
    (log) => log.date >= weekStart && log.date <= weekEnd
  );
  const previousLogs = input.logs.filter(
    (log) => log.date >= previousWeekStart && log.date <= previousWeekEnd
  );

  const currentOpportunities = scheduledOpportunitiesForRange(
    input.schedules,
    input.exceptions,
    weekStart,
    weekEnd
  );
  const previousOpportunities = scheduledOpportunitiesForRange(
    input.schedules,
    input.exceptions,
    previousWeekStart,
    previousWeekEnd
  );

  const habitIds = [...new Set([
    ...currentOpportunities.map((item) => item.habitId),
    ...previousOpportunities.map((item) => item.habitId),
  ])];
  const habits = input.habits
    .filter((habit) => habitIds.includes(habit.id))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  const habitRows: WeeklyHabitReview[] = habits.map((habit) => {
    const current = summarizeOpportunities(
      currentLogs.filter((log) => log.habitId === habit.id),
      currentOpportunities.filter((item) => item.habitId === habit.id)
    );
    const previous = summarizeOpportunities(
      previousLogs.filter((log) => log.habitId === habit.id),
      previousOpportunities.filter((item) => item.habitId === habit.id)
    );
    return {
      habitId: habit.id,
      name: habit.name,
      color: habit.color,
      current,
      previous,
      delta: rateChange(current, previous),
    };
  });

  const current = summarizeOpportunities(currentLogs, currentOpportunities);
  const previous = summarizeOpportunities(previousLogs, previousOpportunities);

  return {
    weekStart,
    weekEnd,
    previousWeekStart,
    previousWeekEnd,
    current,
    previous,
    delta: rateChange(current, previous),
    habits: habitRows,
    contextNotes: contextNotesFor(input.logs, input.habits, weekStart, weekEnd),
    note: input.note?.trim() || null,
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}
