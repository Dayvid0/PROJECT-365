import { currentStreak, longestStreak, STATUS } from "./calculations";
import { isEligibleResolveSource } from "./resolve";
import { habitDayStatus, parseDateKey, scheduledOpportunitiesForRange } from "./schedule";
import type { HabitLog, HabitSchedule, HabitStatus, ScheduleException } from "./types";

/**
 * ETHOS Phase 2 — the achievements and habit-streak domain.
 *
 * One "session" is one fully completed *scheduled* habit-day. Individual
 * occurrences never count separately, optional completions on unscheduled
 * dates never advance a streak, and planned breaks / skips simply remove a
 * scheduled opportunity so they cannot break a run. All date maths uses the
 * user's local habit dates and reuses the existing schedule domain
 * (`scheduledOpportunitiesForRange`, `habitDayStatus`, exceptions and
 * effective-dated schedule versions) — there is no second schedule engine.
 *
 * Restored history never counts: dates present in `restore_history` for the
 * habit are excluded, and a restored habit additionally excludes every date
 * before its `restore_baseline` user-local restore date.
 */

/** Bumped when the qualifying-session rules change. */
export const ACHIEVEMENT_RULE_VERSION = 1;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** True for a `YYYY-MM-DD` key that is also a real calendar date. */
function isCalendarDateKey(value: string): boolean {
  if (!DATE_KEY_PATTERN.test(value)) return false;
  try {
    parseDateKey(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Local YYYY-MM-DD launch date for achievement sessions (no backfill before it).
 *
 * There is deliberately NO fallback date: a date that silently enabled
 * historical backfilling would award milestones for pre-launch history. When
 * `ACHIEVEMENTS_LAUNCH_DATE` is unset or invalid this returns `null`, and the
 * achievement engine treats the launch as unknown — no new achievement can be
 * recorded (already-earned records stay permanent).
 */
export function achievementsLaunchDate(
  env: Record<string, string | undefined> = {}
): string | null {
  const explicit = env.ACHIEVEMENTS_LAUNCH_DATE?.trim();
  if (explicit && isCalendarDateKey(explicit)) return explicit;
  return null;
}

export type AchievementCode =
  | "first-mark"
  | "building-rhythm"
  | "rooted"
  | "resilient"
  | "unshakeable";

export interface AchievementDefinition {
  code: AchievementCode;
  name: string;
  description: string;
  /** Qualifying sessions required. */
  threshold: number;
  /** Stable icon key; the client maps it to a glyph. */
  icon: string;
  sortOrder: number;
}

/**
 * The five permanent milestones. Mirrors the seeded `achievements` table
 * (migration 0039) so the domain stays usable without a database read.
 */
export const ACHIEVEMENT_DEFINITIONS: readonly AchievementDefinition[] = [
  {
    code: "first-mark",
    name: "First Mark",
    description: "You have started building consistency.",
    threshold: 5,
    icon: "first-mark",
    sortOrder: 1,
  },
  {
    code: "building-rhythm",
    name: "Building Rhythm",
    description: "Your repeated effort is becoming a pattern.",
    threshold: 10,
    icon: "building-rhythm",
    sortOrder: 2,
  },
  {
    code: "rooted",
    name: "Rooted",
    description: "You have established a meaningful practice.",
    threshold: 25,
    icon: "rooted",
    sortOrder: 3,
  },
  {
    code: "resilient",
    name: "Resilient",
    description: "You have continued showing up over time.",
    threshold: 50,
    icon: "resilient",
    sortOrder: 4,
  },
  {
    code: "unshakeable",
    name: "Unshakeable",
    description: "You have demonstrated sustained commitment.",
    threshold: 100,
    icon: "unshakeable",
    sortOrder: 5,
  },
];

export function achievementDefinitionFor(code: string): AchievementDefinition | undefined {
  return ACHIEVEMENT_DEFINITIONS.find((definition) => definition.code === code);
}

/** Milestone thresholds in ascending order. */
export const ACHIEVEMENT_THRESHOLDS: readonly number[] = ACHIEVEMENT_DEFINITIONS.map(
  (definition) => definition.threshold
);

export interface AchievementEligibilityContext {
  habitId: string;
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  /** Local dates recorded in `restore_history` for this habit. */
  restoredDates?: readonly string[];
  /** User-local date this habit was restored on, when it came from a restore. */
  restoreBaselineDate?: string | null;
  /** Local YYYY-MM-DD "today". */
  today: string;
  /**
   * Local YYYY-MM-DD launch date. `null` / `undefined` means the launch date is
   * unknown (env unset or invalid): no date may qualify as a session.
   */
  launchDate?: string | null;
}

/** Scheduled opportunities for a habit, grouped by local date. */
function opportunitiesByDate(
  schedules: HabitSchedule[],
  exceptions: ScheduleException[],
  habitId: string,
  start: string,
  end: string
): Map<string, number[]> {
  const grouped = new Map<string, number[]>();
  if (start > end) return grouped;
  for (const opportunity of scheduledOpportunitiesForRange(
    schedules,
    exceptions,
    start,
    end,
    habitId
  )) {
    const list = grouped.get(opportunity.date) ?? [];
    list.push(opportunity.occurrence);
    grouped.set(opportunity.date, list);
  }
  return grouped;
}

function logsByDate(logs: readonly HabitLog[], habitId: string): Map<string, HabitLog[]> {
  const grouped = new Map<string, HabitLog[]>();
  for (const log of logs) {
    if (log.habitId !== habitId) continue;
    const list = grouped.get(log.date) ?? [];
    list.push(log);
    grouped.set(log.date, list);
  }
  return grouped;
}

/**
 * Every scheduled date for a habit that may still count as a session:
 * on/after the launch date, on/before today (a future scheduled date never
 * affects the current streak), not in restore history, and not before a
 * restore baseline. Unscheduled dates are simply absent, so optional
 * completions never add sessions and never break a streak.
 *
 * An unknown launch date (`null`/`undefined`) fails safe: no date is eligible.
 */
export function eligibleAchievementDates(input: {
  habitId: string;
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  restoredDates?: readonly string[];
  restoreBaselineDate?: string | null;
  today: string;
  launchDate?: string | null;
}): string[] {
  const launch = input.launchDate ?? null;
  if (launch === null) return [];
  const restored = new Set(input.restoredDates ?? []);
  const baseline = input.restoreBaselineDate ?? null;
  if (!input.schedules.length) return [];

  const opportunities = opportunitiesByDate(
    input.schedules,
    input.exceptions,
    input.habitId,
    launch,
    input.today
  );
  const dates: string[] = [];
  for (const date of opportunities.keys()) {
    if (date < launch || date > input.today) continue;
    if (restored.has(date)) continue;
    if (baseline !== null && date < baseline) continue;
    dates.push(date);
  }
  return dates.sort();
}

/**
 * Day status for one habit-day using the shared schedule semantics: a
 * scheduled day is complete only when every scheduled occurrence is complete.
 */
export function achievementDayStatus(
  habitId: string,
  date: string,
  logs: HabitLog[],
  schedules: HabitSchedule[],
  exceptions: ScheduleException[]
): HabitStatus | undefined {
  const occurrences = scheduledOpportunitiesForRange(
    schedules,
    exceptions,
    date,
    date,
    habitId
  ).map((opportunity) => opportunity.occurrence);
  const dayLogs = logs.filter((log) => log.habitId === habitId && log.date === date);
  return habitDayStatus(occurrences, dayLogs);
}

/**
 * True when one habit-day is a qualifying achievement session: it is an
 * eligible scheduled date, the day is fully complete (all required
 * occurrences), and every required occurrence has an eligible-source log.
 * Restored history is excluded by the date filters above.
 *
 * An unknown launch date (`null`/`undefined`) fails safe: nothing qualifies.
 */
export function isAchievementSessionEligible(
  date: string,
  logs: HabitLog[],
  ctx: AchievementEligibilityContext
): boolean {
  const launch = ctx.launchDate ?? null;
  if (launch === null) return false;
  if (date < launch || date > ctx.today) return false;
  if ((ctx.restoredDates ?? []).includes(date)) return false;
  const baseline = ctx.restoreBaselineDate ?? null;
  if (baseline !== null && date < baseline) return false;

  const occurrences = [
    ...new Set(
      scheduledOpportunitiesForRange(
        ctx.schedules,
        ctx.exceptions,
        date,
        date,
        ctx.habitId
      ).map((opportunity) => opportunity.occurrence)
    ),
  ];
  if (!occurrences.length) return false;

  const dayLogs = logs.filter((log) => log.habitId === ctx.habitId && log.date === date);
  if (habitDayStatus(occurrences, dayLogs) !== STATUS.COMPLETE) return false;

  const logByOccurrence = new Map(dayLogs.map((log) => [log.occurrence ?? 1, log]));
  return occurrences.every((occurrence) => {
    const log = logByOccurrence.get(occurrence);
    return log?.source !== undefined && isEligibleResolveSource(log.source);
  });
}

export interface HabitAchievementInput extends AchievementEligibilityContext {
  logs: HabitLog[];
}

export interface HabitAchievementData {
  habitId: string;
  /** Scheduled, non-restored, post-launch dates on or before today. */
  eligibleDates: string[];
  /** Subset of `eligibleDates` that qualify as one session each. */
  sessionDates: string[];
  totalSessions: number;
  currentStreak: number;
  personalBest: number;
  /** Lowest milestone above `totalSessions`, or null when every one is earned. */
  nextMilestone: AchievementDefinition | null;
  /** `current / target` progress toward `nextMilestone`. */
  nextMilestoneProgress: { current: number; target: number } | null;
}

/**
 * Authoritative achievement data for one habit as of a local date.
 *
 * `currentStreak` reuses the shared `currentStreak` semantics scored over the
 * eligible scheduled dates: it counts the consecutive run ending at the latest
 * session date on or before today, and an incomplete or unlogged today gets one
 * grace pass instead of breaking the run. A missed scheduled day that has
 * already passed is absent from the run and therefore breaks it. `personalBest`
 * is the longest run of consecutive sessions across all eligible dates.
 *
 * An unknown launch date (`null`/`undefined`) fails safe: the habit has no
 * eligible dates, zero sessions, zero streaks, and the first milestone is
 * reported as untouched progress toward its threshold.
 */
export function habitAchievementData(input: HabitAchievementInput): HabitAchievementData {
  const launch = input.launchDate ?? null;
  if (launch === null) {
    const firstMilestone = ACHIEVEMENT_DEFINITIONS[0] ?? null;
    return {
      habitId: input.habitId,
      eligibleDates: [],
      sessionDates: [],
      totalSessions: 0,
      currentStreak: 0,
      personalBest: 0,
      nextMilestone: firstMilestone,
      nextMilestoneProgress: firstMilestone
        ? { current: 0, target: firstMilestone.threshold }
        : null,
    };
  }
  const baseline = input.restoreBaselineDate ?? null;
  const restored = new Set(input.restoredDates ?? []);

  const opportunities = opportunitiesByDate(
    input.schedules,
    input.exceptions,
    input.habitId,
    launch,
    input.today
  );
  const logs = logsByDate(input.logs, input.habitId);
  const context: AchievementEligibilityContext = {
    habitId: input.habitId,
    schedules: input.schedules,
    exceptions: input.exceptions,
    restoredDates: input.restoredDates,
    restoreBaselineDate: baseline,
    today: input.today,
    launchDate: launch,
  };

  const eligibleDates: string[] = [];
  const sessionDates: string[] = [];
  for (const date of [...opportunities.keys()].sort()) {
    if (date < launch || date > input.today) continue;
    if (restored.has(date)) continue;
    if (baseline !== null && date < baseline) continue;
    eligibleDates.push(date);
    // One shared eligibility rule for sessions and milestones.
    if (isAchievementSessionEligible(date, logs.get(date) ?? [], context)) {
      sessionDates.push(date);
    }
  }

  // Synthetic logs holding exactly the qualifying session dates. The shared
  // streak helpers are then scored over the full eligible-date list so a missed
  // scheduled day still breaks a run (scoring over session dates alone would
  // silently skip the gap).
  const sessionLogs = sessionDates.map<HabitLog>((date) => ({
    habitId: input.habitId,
    date,
    status: STATUS.COMPLETE,
    updatedAt: `${date}T00:00:00.000Z`,
  }));
  const best = longestStreak(sessionLogs, eligibleDates);
  const todayParts = parseDateKey(input.today);
  // Local midnight keeps the helper's local-date key equal to the user-local day.
  const todayDate = new Date(todayParts.year, todayParts.month - 1, todayParts.day);
  const current = currentStreak(sessionLogs, todayDate, eligibleDates);

  const totalSessions = sessionDates.length;
  const nextMilestone =
    ACHIEVEMENT_DEFINITIONS.find((definition) => definition.threshold > totalSessions) ?? null;

  return {
    habitId: input.habitId,
    eligibleDates,
    sessionDates,
    totalSessions,
    currentStreak: current,
    personalBest: best,
    nextMilestone,
    nextMilestoneProgress: nextMilestone
      ? { current: totalSessions, target: nextMilestone.threshold }
      : null,
  };
}

export interface MilestoneReach {
  code: AchievementCode;
  threshold: number;
  /** Local date of the qualifying session that first reached the threshold. */
  earnedDate: string;
  /** Consecutive session run ending on `earnedDate`, within eligible dates. */
  streakAtAward: number;
}

/**
 * Pure milestone evaluation: which milestones has this habit newly reached?
 * A milestone is reached when the total session count is at or above its
 * threshold and the user has not already recorded it for this habit identity.
 * `earnedDate` is the date of the threshold-th session (the session that first
 * reached the milestone) and `streakAtAward` is the consecutive-session run
 * ending on that date, measured over the eligible scheduled dates so a missed
 * scheduled day still breaks the run.
 */
export function evaluateAchievements(
  data: Pick<HabitAchievementData, "eligibleDates" | "sessionDates">,
  alreadyEarnedCodes: readonly string[]
): MilestoneReach[] {
  const earned = new Set(alreadyEarnedCodes);
  const reaches: MilestoneReach[] = [];
  for (const definition of ACHIEVEMENT_DEFINITIONS) {
    if (earned.has(definition.code)) continue;
    if (data.sessionDates.length < definition.threshold) continue;
    const earnedDate = data.sessionDates[definition.threshold - 1]!;
    reaches.push({
      code: definition.code,
      threshold: definition.threshold,
      earnedDate,
      streakAtAward: streakEndingAt(data.eligibleDates, data.sessionDates, earnedDate),
    });
  }
  return reaches;
}

/** Consecutive-session run ending on `date`, measured over eligible dates. */
export function streakEndingAt(
  eligibleDates: readonly string[],
  sessionDates: readonly string[],
  date: string
): number {
  const sessions = new Set(sessionDates);
  let run = 0;
  for (const eligible of eligibleDates) {
    if (eligible > date) break;
    run = sessions.has(eligible) ? run + 1 : 0;
  }
  return Math.max(run, 1);
}

/** Wire notice for a milestone recorded by a server-confirmed mutation. */
export interface EarnedAchievementNotice {
  habitId: string;
  habitName: string;
  code: AchievementCode;
  name: string;
  earnedDate: string;
}

/** Per-habit streak and milestone progress, as sent to the client. */
export interface AchievementHabitSummary {
  habitId: string;
  habitName: string;
  currentStreak: number;
  personalBest: number;
  totalSessions: number;
  /** Lowest milestone above the current session count, or null when all are earned. */
  nextMilestone: AchievementDefinition | null;
  /** `current / target` progress toward `nextMilestone`. */
  progress: { current: number; target: number } | null;
  earnedCodes: string[];
}

/** One permanently recorded milestone for a habit identity. */
export interface AchievementRecord {
  id: string;
  userId: string;
  habitId: string;
  achievementCode: string;
  habitNameSnapshot: string;
  earnedDate: string;
  earnedAt: string;
  streakAtAward: number;
  ruleVersion: number | null;
}

/** Payload of `GET /api/workspace/achievements`. */
export interface AchievementsResponse {
  definitions: AchievementDefinition[];
  habits: AchievementHabitSummary[];
  achievements: AchievementRecord[];
}
