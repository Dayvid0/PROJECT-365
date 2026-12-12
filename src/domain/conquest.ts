import { logKey } from "./calculations";
import type { Habit, HabitCategory, HabitLog, HabitSchedule, ProgressSummary, ScheduleException } from "./types";
import { addDays, scheduledOpportunitiesForRange, summarizeOpportunities } from "./schedule";

export const CONQUEST_PILLARS = ["physical", "mental", "financial", "spiritual"] as const;
export type ConquestPillar = (typeof CONQUEST_PILLARS)[number];

export type AreaId = ConquestPillar;

export interface Area {
  id: AreaId;
  name: string;
  description: string;
  habitsDone: number;
  habitsTotal: number;
}

export interface ConquestPillarMeta {
  id: ConquestPillar;
  label: string;
  description: string;
  /** Default habit categories mapped to this pillar. Users can customize later. */
  defaultCategories: HabitCategory[];
}

export const CONQUEST_PILLAR_META: Record<ConquestPillar, ConquestPillarMeta> = {
  physical: {
    id: "physical",
    label: "Physical",
    description: "Move, train, and care for your body.",
    defaultCategories: ["health", "routine"],
  },
  mental: {
    id: "mental",
    label: "Mental",
    description: "Learn, build, and sharpen your mind.",
    defaultCategories: ["learning"],
  },
  financial: {
    id: "financial",
    label: "Financial",
    description: "Do the work that builds stability and opportunity.",
    defaultCategories: ["work"],
  },
  spiritual: {
    id: "spiritual",
    label: "Spiritual",
    description: "Reflect, reset, and stay grounded.",
    defaultCategories: ["mindset", "other"],
  },
};

export type PillarCategoryMap = Record<ConquestPillar, HabitCategory[]>;

/**
 * Every habit category belongs to exactly one pillar (owner decision, QA D2):
 * routine habits count toward Physical and other habits toward Spiritual, so
 * the four area totals always sum to the day's scheduled opportunities.
 * The first category per pillar is the default for "Add a habit" in that area.
 */
export const DEFAULT_PILLAR_CATEGORY_MAP: PillarCategoryMap = {
  physical: ["health", "routine"],
  mental: ["learning"],
  financial: ["work"],
  spiritual: ["mindset", "other"],
};

export interface PillarDayProgress {
  pillar: ConquestPillar;
  label: string;
  description: string;
  habitIds: string[];
  summary: ProgressSummary;
  /** Distinct scheduled habits, done only when all their occurrences are complete. */
  habitsTotal: number;
  habitsDone: number;
  /** Any recorded progress (complete or partial) counts as meaningful progress. */
  hasProgress: boolean;
  /** All scheduled opportunities were completed. */
  isComplete: boolean;
  /** No habits/opportunities mapped for this day. */
  isEmpty: boolean;
}

export interface DailyConquestScore {
  date: string;
  pillars: PillarDayProgress[];
  won: number;
  total: number;
  /** Meaningful progress recorded in all pillars that have scheduled opportunities. */
  isConquered: boolean;
  /** Ratio of won pillars to total pillars (total is always 4). */
  score: number;
}

export function resolvePillarForCategory(
  category: HabitCategory,
  map: PillarCategoryMap = DEFAULT_PILLAR_CATEGORY_MAP
): ConquestPillar | null {
  for (const pillar of CONQUEST_PILLARS) {
    if (map[pillar].includes(category)) return pillar;
  }
  return null;
}

export function habitsForPillar(
  habits: Habit[],
  pillar: ConquestPillar,
  map: PillarCategoryMap = DEFAULT_PILLAR_CATEGORY_MAP
): Habit[] {
  const categories = new Set(map[pillar]);
  return habits.filter((habit) => habit.isActive && categories.has(habit.category));
}

export function summarizePillarDay(args: {
  pillar: ConquestPillar;
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  date: string;
  map?: PillarCategoryMap;
}): PillarDayProgress {
  const { pillar, habits, logs, schedules, exceptions, date, map = DEFAULT_PILLAR_CATEGORY_MAP } = args;
  const meta = CONQUEST_PILLAR_META[pillar];
  const pillarHabits = habitsForPillar(habits, pillar, map);
  const opportunities = pillarHabits.flatMap((habit) =>
    scheduledOpportunitiesForRange(schedules, exceptions, date, date, habit.id)
  );
  const relevantLogs = logs.filter(
    (log) => log.date === date && pillarHabits.some((habit) => habit.id === log.habitId)
  );
  const summary = summarizeOpportunities(relevantLogs, opportunities);
  const hasProgress = summary.completed > 0 || summary.partial > 0;
  const isComplete = summary.scheduled > 0 && summary.missed === 0 && summary.partial === 0 && summary.completed === summary.scheduled;

  const statusByOpportunity = new Map(relevantLogs.map((log) => [logKey(log), log.status]));
  const scheduledHabits = new Set(opportunities.map(({ habitId }) => habitId));
  const doneHabits = new Set(scheduledHabits);
  for (const opportunity of opportunities) {
    if (statusByOpportunity.get(logKey(opportunity)) !== 1) {
      doneHabits.delete(opportunity.habitId);
    }
  }

  return {
    pillar,
    label: meta.label,
    description: meta.description,
    habitIds: pillarHabits.map((habit) => habit.id),
    summary,
    habitsDone: doneHabits.size,
    habitsTotal: scheduledHabits.size,
    hasProgress,
    isComplete,
    isEmpty: summary.scheduled === 0,
  };
}

export function getDailyConquestScore(args: {
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  date: string;
  map?: PillarCategoryMap;
}): DailyConquestScore {
  const pillars = CONQUEST_PILLARS.map((pillar) =>
    summarizePillarDay({ ...args, pillar })
  );
  const won = pillars.filter((pillar) => pillar.hasProgress).length;
  const total = CONQUEST_PILLARS.length;
  // A day is conquered when every pillar that has scheduled opportunities has progress,
  // and at least one pillar was scheduled. Pillars with nothing scheduled are not counted as failures.
  const scheduledPillars = pillars.filter((pillar) => !pillar.isEmpty);
  const isConquered = scheduledPillars.length > 0 && scheduledPillars.every((pillar) => pillar.hasProgress);

  return {
    date: args.date,
    pillars,
    won,
    total,
    isConquered,
    score: won / total,
  };
}

export function getDailyConquestAreas({ pillars }: DailyConquestScore): Area[] {
  return pillars.map(({ pillar, label, description, habitsDone, habitsTotal }) => ({
    id: pillar,
    name: label,
    description,
    habitsDone,
    habitsTotal,
  }));
}

export function getDailyConquestScoresForRange(args: {
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  startDate: string;
  endDate: string;
  map?: PillarCategoryMap;
}): DailyConquestScore[] {
  const { startDate, endDate, ...rest } = args;
  const scores: DailyConquestScore[] = [];
  let cursor = startDate;
  for (let i = 0; i < 370 && cursor <= endDate; i += 1) {
    scores.push(getDailyConquestScore({ ...rest, date: cursor }));
    cursor = addDays(cursor, 1);
  }
  return scores;
}

export function getConquestStreak(args: {
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  endDate: string;
  lookbackDays?: number;
  map?: PillarCategoryMap;
}): { current: number; best: number; totalConquered: number } {
  const { endDate, lookbackDays = 366, ...rest } = args;
  // Walk backward from endDate for current streak.
  let current = 0;
  let cursor = endDate;
  // Don't break today's streak if today has no schedule/progress yet; but do count it if conquered.
  // We check day by day backwards.
  let started = false;
  for (let i = 0; i < lookbackDays; i++) {
    const score = getDailyConquestScore({ ...rest, date: cursor });
    const hasScheduled = score.pillars.some((p) => !p.isEmpty);
    if (!hasScheduled) {
      // No scheduled pillars - skip (rest/unscheduled day) but don't break after started? 
      // Better to not count unscheduled days.
      if (started) break;
      // if today unscheduled, look back one more day
      cursor = addDays(cursor, -1);
      continue;
    }
    if (score.isConquered) {
      current += 1;
      started = true;
      cursor = addDays(cursor, -1);
    } else {
      // If it's the endDate (today) and not conquered but has schedule, allow grace like habit streaks:
      // don't count today as conquered, but don't break yesterday's streak.
      if (!started && i === 0) {
        cursor = addDays(cursor, -1);
        started = true; // we've evaluated today
        continue;
      }
      break;
    }
  }

  // Best streak over lookback window.
  let best = 0;
  let run = 0;
  let totalConquered = 0;
  // Iterate forward from earliest to endDate.
  const start = addDays(endDate, -(lookbackDays - 1));
  let day = start;
  for (let i = 0; i < lookbackDays; i++) {
    const score = getDailyConquestScore({ ...rest, date: day });
    const hasScheduled = score.pillars.some((p) => !p.isEmpty);
    if (hasScheduled && score.isConquered) {
      run += 1;
      totalConquered += 1;
      if (run > best) best = run;
    } else if (hasScheduled) {
      run = 0;
    }
    // unscheduled days don't break or extend
    day = addDays(day, 1);
  }

  return { current, best: Math.max(best, current), totalConquered };
}
