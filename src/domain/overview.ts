import type { Task } from "./tasks";
import type { PlannerItem } from "./planner";
import type { FinanceSummary } from "./finance/types";
import type { FocusSession } from "./focus";
import type { HabitStatus } from "./types";

export interface OverviewTaskSection {
  today: Task[];
  overdue: Task[];
  completedToday: number;
}

/** One habit scheduled today: authoritative earned fraction plus day status. */
export interface OverviewHabitDayProgress {
  habitId: string;
  name: string;
  /** gridDayStatus semantics: 1 done, 0.5 partial, 0 explicit miss, null not logged. */
  status: HabitStatus | null;
  /** Earned ÷ scheduled occurrences today (0..1), never rounded up to complete. */
  fraction: number;
  scheduled: number;
  completed: number;
  partial: number;
}

export interface OverviewHabitsSection {
  scheduled: number;
  completed: number;
  partial: number;
  /** Bounded preview (max 8, habit order) for per-habit rings. Additive in WP11.4. */
  today: OverviewHabitDayProgress[];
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
  /** Recorded focus-work seconds for the trailing 7 local days ending on `date`. Additive in WP11.4. */
  last7Days: { date: string; seconds: number }[];
}

/** Compact active-goal preview using the authoritative manual-progress rule. Additive in WP11.4. */
export interface OverviewGoalPreview {
  id: string;
  title: string;
  /** Null when no measurable progress exists — never fabricated. */
  progressPercent: number | null;
  progressText: string;
  milestonesDone: number;
  milestonesTotal: number;
  nextMilestoneTitle: string | null;
  nextMilestoneDueDate: string | null;
  targetDate: string | null;
}

export interface OverviewGoalsSection {
  active: OverviewGoalPreview[];
}

/** Metadata-only view of the most recently updated unfinished book. Notes are never included. Additive in WP11.4. */
export interface OverviewReadingCurrent {
  id: string;
  title: string;
  author: string;
  currentPage: number;
  totalPages: number;
  progressPercent: number | null;
  lastSession: { date: string; pagesRead: number; minutes: number } | null;
}

export interface OverviewReadingSection {
  current: OverviewReadingCurrent | null;
}

/**
 * "Is today going well, is the week holding, and what needs attention?"
 * Additive section computed from the same authoritative records as the
 * sections above. Habit rates use earned ÷ scheduled (partial counts 0.5),
 * matching summarizeOpportunities. A streak counts consecutive scheduled
 * days with any logged progress (complete or partial); a pending today does
 * not break a streak.
 */
export interface OverviewPulseSection {
  today: {
    habitsScheduled: number;
    habitsCompleted: number;
    habitsPartial: number;
    /** Tasks whose completedAt falls on `date` in the profile timezone. */
    tasksCompleted: number;
    /** Open tasks (pending/in_progress, not archived) due on or before `date`. */
    tasksDueOpen: number;
    focusSeconds: number;
  };
  last7Days: {
    from: string;
    habitsScheduled: number;
    habitsCompleted: number;
    habitsPartial: number;
    habitRatePercent: number | null;
    previousHabitRatePercent: number | null;
    tasksCompleted: number;
    focusSeconds: number;
    readingPages: number;
    readingMinutes: number;
  };
  /** Habits scheduled yesterday with no logged progress (status null or explicit miss). */
  missedYesterday: { habitId: string; name: string }[];
  /** Longest current streaks (2+ days), longest first, max 5. */
  streaks: { habitId: string; name: string; currentStreakDays: number }[];
  overdueTaskCount: number;
}

export interface OverviewResponse {
  date: string;
  timezone: string;
  tasks: OverviewSection<OverviewTaskSection>;
  habits: OverviewSection<OverviewHabitsSection>;
  planner: OverviewSection<OverviewPlannerSection>;
  finance: OverviewSection<OverviewFinanceSection>;
  focus: OverviewSection<OverviewFocusSection>;
  goals: OverviewSection<OverviewGoalsSection>;
  reading: OverviewSection<OverviewReadingSection>;
  pulse: OverviewSection<OverviewPulseSection>;
  generatedAt: string;
}
