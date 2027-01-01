import { daysBetween } from "./schedule";
import type { HabitStatus } from "./types";

/**
 * Pure owner-console metrics. Everything here is derived from workspace
 * records; nothing is stored or estimated.
 */

export type OwnerUserStatus = "new" | "active" | "inactive";

/**
 * Consecutive completed scheduled days ending at `todayKey`, mirroring
 * `domain/calculations.ts#currentStreak` but with an explicit account-local
 * "today" date key instead of a Date that depends on the server timezone.
 * Today may be unlogged (one grace pass); an explicit miss or partial breaks
 * the run.
 */
export function currentStreakFromStatuses(input: {
  statusByDate: ReadonlyMap<string, HabitStatus>;
  scheduledDates: readonly string[];
  todayKey: string;
}): number {
  const eligible = [...new Set(input.scheduledDates)]
    .filter((date) => date <= input.todayKey)
    .sort()
    .reverse();
  let streak = 0;
  let graceUsed = false;
  for (const date of eligible) {
    const status = input.statusByDate.get(date);
    if (status === 1) {
      streak += 1;
      continue;
    }
    if (!graceUsed && date === input.todayKey && status === undefined) {
      graceUsed = true;
      continue;
    }
    break;
  }
  return streak;
}

/**
 * Consistency = completed scheduled opportunities ÷ planned scheduled
 * opportunities. `planned` always equals completed + partial + missed
 * (see summarizeFollowThrough), so the rate is bounded 0..1 by construction.
 */
export function consistencyRate(completed: number, planned: number): number | null {
  if (planned <= 0) return null;
  return completed / planned;
}

/** "new" = created within the last 7 local days; "active" = activity in the last 30 local days. */
export function ownerUserStatus(input: {
  createdOn: string;
  lastActiveOn: string | null;
  todayKey: string;
}): OwnerUserStatus {
  if (daysBetween(input.createdOn, input.todayKey) <= 6) return "new";
  if (input.lastActiveOn && daysBetween(input.lastActiveOn, input.todayKey) <= 29) return "active";
  return "inactive";
}

export interface GrowthPoint {
  /** UTC month key, YYYY-MM. */
  month: string;
  label: string;
  /** Accounts created in this month. */
  added: number;
  /** Accounts created on or before the end of this month. */
  total: number;
}

function monthOffset(monthKey: string, offset: number): string {
  const [year = 0, month = 1] = monthKey.split("-").map(Number);
  const total = year * 12 + (month - 1) + offset;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

function monthLabel(monthKey: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(
    new Date(`${monthKey}-01T00:00:00Z`)
  );
}

/**
 * Cumulative account growth over the trailing `months` UTC months, ending with
 * the month containing `now`. `total` is the cumulative count through that
 * month; `added` is the count created in it. No projection or smoothing.
 */
export function buildGrowthSeries(
  createdAt: readonly string[],
  now: Date,
  months = 6
): GrowthPoint[] {
  const endMonth = now.toISOString().slice(0, 7);
  const counts = new Map<string, number>();
  for (const instant of createdAt) {
    const key = new Date(instant).toISOString().slice(0, 7);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  const points: GrowthPoint[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const month = monthOffset(endMonth, -i);
    const added = counts.get(month) ?? 0;
    const total = sorted
      .filter(([key]) => key <= month)
      .reduce((sum, [, value]) => sum + value, 0);
    points.push({ month, label: monthLabel(month), added, total });
  }
  return points;
}

/** Relative change vs the previous comparable period; `null` when there is no baseline. */
export function deltaPercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return (current - previous) / previous;
}

export const OWNER_KPI_DEFINITIONS = {
  totalUsers:
    "Total Users counts every registered account right now. Its delta compares new sign-ups in the last 30 days with the 30 days before that.",
  active30d:
    "Active (30d) counts accounts with at least one valid check-in on any of their last 30 account-local days, including today. A valid check-in is a fully completed habit-day whose required occurrences all carry an eligible source; restored days, skips, planned breaks and import/system logs never count.",
  streaks:
    "Habit Streaks ≥ 7d counts accounts with a streak of at least 7 scheduled days. Both today’s count and the count 7 days ago use only currently active habits.",
  achievements:
    "Achievements Earned counts earned achievement rows across all accounts. Its delta is the number earned in the last 30 days.",
  consistency:
    "Consistency (30d) = completed ÷ planned scheduled opportunities over the last 30 complete account-local days, using the same exclusions as follow-through: rest days, skips, planned breaks, restored history and ineligible-source records are never planned or missed.",
  streak:
    "Habit Streak is the best current streak across the account's active habits: consecutive fully completed scheduled days ending today, with one grace pass for an unlogged today.",
  lastActive:
    "Last Active is the most recent of the account's last session activity, valid check-in, completed task, completed focus session or reading session. Total Logins counts sign-in session rows; sessions that expired and were pruned are not counted.",
  growth:
    "Platform Growth plots cumulative registered accounts at the end of each UTC month plus the accounts added in that month. It is a count of stored sign-up timestamps; no projection or smoothing is applied.",
} as const;
