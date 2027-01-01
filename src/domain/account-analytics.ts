import { achievementDefinitionFor } from "./achievements";
import { isEligibleResolveSource } from "./resolve";
import {
  addDays,
  daysBetween,
  habitDayStatus,
  localDateForInstant,
  parseDateKey,
  scheduledOpportunitiesForRange,
  startOfWeekDate,
  summarizeOpportunities,
} from "./schedule";
import type { HabitLog, HabitSchedule, ScheduleException, WeekStart } from "./types";

/**
 * Account-level analytics derived only from workspace records (never browser
 * telemetry). Every function here is pure and framework-free so the same rules
 * can be exercised without a database.
 */

export type AccountHabitLog = HabitLog & { isSkip?: boolean; plannedBreak?: boolean };

function toMs(value: string | Date): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/** UTC Monday date key for an instant. */
export function utcWeekStart(instant: string | Date): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  return startOfWeekDate(date.toISOString().slice(0, 10), 1);
}

/**
 * True when a date key is a UTC Monday — the only valid signup-cohort key.
 */
export function isUtcMondayWeekStart(key: string): boolean {
  try {
    parseDateKey(key);
  } catch {
    return false;
  }
  return startOfWeekDate(key, 1) === key;
}

/** Normalise a cohort query value; non-Monday or malformed dates are rejected. */
export function cohortWeekKey(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !value) return null;
  return isUtcMondayWeekStart(value) ? value : null;
}

/**
 * First account-local date that is fully observed inside the half-open
 * observation interval `[start, end)` expressed as instants.
 *
 * The local day containing `start` is only partially inside the interval
 * unless `start` lands exactly on local midnight, so it is excluded.
 */
export function firstCompleteLocalDate(start: string | Date, timezone: string): string {
  const instant = start instanceof Date ? start : new Date(start);
  const atStart = localDateForInstant(instant, timezone);
  const beforeStart = localDateForInstant(new Date(instant.getTime() - 1), timezone);
  return atStart === beforeStart ? addDays(atStart, 1) : atStart;
}

/**
 * Last account-local date that is fully observed inside the half-open
 * observation interval `[start, end)` expressed as instants.
 *
 * The local day containing `end` is only partially observed unless `end`
 * lands exactly on local midnight, so it is never treated as a completed
 * observation period.
 */
export function lastCompleteLocalDate(end: string | Date, timezone: string): string {
  const instant = end instanceof Date ? end : new Date(end);
  return addDays(localDateForInstant(instant, timezone), -1);
}

/**
 * Exactly `days` fully elapsed account-local dates ending at the last complete
 * local date; the incomplete current local day is excluded.
 */
export function lastCompleteLocalDateRange(
  end: string | Date,
  timezone: string,
  days: number
): { startDate: string; endDate: string } {
  if (!Number.isInteger(days) || days <= 0) {
    throw new RangeError("days must be a positive integer");
  }
  const endDate = lastCompleteLocalDate(end, timezone);
  return { startDate: addDays(endDate, -(days - 1)), endDate };
}

/**
 * A first valid check-in must fall on/after the account-local date of the
 * account's first habit creation and on/before the last observed local date.
 * A check-in on the partial current local day is an observed event (return
 * windows still stay in progress because they use lastCompleteLocalDate).
 */
export function firstObservedValidCheckInDate(input: {
  validDates: Iterable<string>;
  timezone: string;
  firstHabitAt?: string | Date | null;
  through: string | Date;
}): string | null {
  if (input.firstHabitAt == null) return null;
  const firstHabitMs = toMs(input.firstHabitAt);
  const throughMs = toMs(input.through);
  if (firstHabitMs >= throughMs) return null;
  const firstHabitLocal = localDateForInstant(new Date(firstHabitMs), input.timezone);
  const throughLocal = localDateForInstant(new Date(throughMs - 1), input.timezone);
  let earliest: string | null = null;
  for (const date of input.validDates) {
    if (date < firstHabitLocal || date > throughLocal) continue;
    if (earliest === null || date < earliest) earliest = date;
  }
  return earliest;
}

/**
 * The account-local day containing `end - 1ms` when that day is only
 * partially observed (the interval ends mid-day), otherwise `undefined`.
 */
export function partialObservedLocalDate(
  end: string | Date,
  timezone: string
): string | undefined {
  const instant = end instanceof Date ? end : new Date(end);
  const observedLast = localDateForInstant(new Date(instant.getTime() - 1), timezone);
  return observedLast > lastCompleteLocalDate(instant, timezone) ? observedLast : undefined;
}

/**
 * Local dates where a habit was genuinely completed under the authoritative
 * Resolve provenance rule: every required occurrence is complete, has an
 * eligible-source log, is not restored history, and is not a skip/planned break.
 *
 * Deliberately does NOT require a Resolve launch date and does NOT require
 * `habit.isActive`: archived habits keep their historical valid check-ins, and
 * historical activation must not be lost.
 */
export function validCheckInDates(input: {
  habitId: string;
  logs: readonly AccountHabitLog[];
  schedules: readonly HabitSchedule[];
  exceptions: readonly ScheduleException[];
  restoredDates?: Iterable<string>;
  from?: string;
  to?: string;
}): Set<string> {
  const restored = new Set(input.restoredDates ?? []);
  const grouped = new Map<string, AccountHabitLog[]>();
  for (const log of input.logs) {
    if (log.habitId !== input.habitId) continue;
    if (input.from !== undefined && log.date < input.from) continue;
    if (input.to !== undefined && log.date > input.to) continue;
    const list = grouped.get(log.date);
    if (list) list.push(log);
    else grouped.set(log.date, [log]);
  }

  const valid = new Set<string>();
  for (const [date, dayLogs] of grouped) {
    if (restored.has(date)) continue;
    if (dayLogs.some((log) => log.isSkip === true || log.plannedBreak === true)) continue;

    const opportunities = scheduledOpportunitiesForRange(
      [...input.schedules],
      [...input.exceptions],
      date,
      date,
      input.habitId
    );
    const requiredOccurrences = opportunities.length
      ? [...new Set(opportunities.map((opportunity) => opportunity.occurrence))]
      : [...new Set(dayLogs.map((log) => log.occurrence ?? 1))];
    if (!requiredOccurrences.length) continue;
    if (habitDayStatus(requiredOccurrences, [...dayLogs]) !== 1) continue;

    const logByOccurrence = new Map(dayLogs.map((log) => [log.occurrence ?? 1, log]));
    const eligible = requiredOccurrences.every((occurrence) => {
      const log = logByOccurrence.get(occurrence);
      return log?.source !== undefined && isEligibleResolveSource(log.source);
    });
    if (!eligible) continue;
    valid.add(date);
  }
  return valid;
}

/**
 * Meaningful activity = a valid habit check-in, a completed task, a completed
 * focus session, or a reading session. Browser and page-view data are never
 * accepted here.
 */
export function meaningfulActivityDates(input: {
  validCheckInDates: Iterable<string>;
  timezone: string;
  completedTaskAt?: readonly (string | Date)[];
  completedFocusAt?: readonly (string | Date)[];
  readingDates?: readonly string[];
}): Set<string> {
  const dates = new Set<string>(input.validCheckInDates);
  for (const instant of input.completedTaskAt ?? []) {
    dates.add(localDateForInstant(instant, input.timezone));
  }
  for (const instant of input.completedFocusAt ?? []) {
    dates.add(localDateForInstant(instant, input.timezone));
  }
  for (const date of input.readingDates ?? []) {
    dates.add(date);
  }
  return dates;
}

export interface FunnelAccount {
  userId: string;
  timezone: string;
  createdAt: string | Date;
  firstHabitAt?: string | Date | null;
  firstValidCheckInDate?: string | null;
  meaningfulDates: ReadonlySet<string>;
  signupWeek: string;
}

export interface ActivationFunnel {
  cohortWeek: string | null;
  registered: number;
  firstHabit: { count: number; rate: number | null };
  firstValidCheckIn: {
    count: number;
    rateFromRegistered: number | null;
    rateFromFirstHabit: number | null;
  };
  return7: { eligible: number; returned: number; inProgress: number; rate: number | null };
  return30: { eligible: number; returned: number; inProgress: number; rate: number | null };
}

function hasMeaningfulDate(
  dates: ReadonlySet<string>,
  start: string,
  end: string,
  throughLocal: string
): boolean {
  const upper = end <= throughLocal ? end : throughLocal;
  for (const date of dates) {
    if (date >= start && date <= upper) return true;
  }
  return false;
}

function returnWindowMetric(
  accounts: readonly FunnelAccount[],
  throughMs: number,
  days: number
): { eligible: number; returned: number; inProgress: number; rate: number | null } {
  let eligible = 0;
  let returned = 0;
  let inProgress = 0;
  for (const account of accounts) {
    const start = firstObservedValidCheckInDate({
      validDates: account.firstValidCheckInDate ? [account.firstValidCheckInDate] : [],
      timezone: account.timezone,
      firstHabitAt: account.firstHabitAt,
      through: new Date(throughMs),
    });
    if (!start) continue;
    // Only fully elapsed account-local days count as observed: the account's
    // current local day is still in progress and must never complete a window.
    const lastComplete = lastCompleteLocalDate(new Date(throughMs), account.timezone);
    const elapsed = daysBetween(start, lastComplete);
    if (elapsed < days) {
      inProgress += 1;
      continue;
    }
    eligible += 1;
    const windowEnd = addDays(start, days);
    let found = false;
    for (const date of account.meaningfulDates) {
      if (date > start && date <= windowEnd) {
        found = true;
        break;
      }
    }
    if (found) returned += 1;
  }
  return { eligible, returned, inProgress, rate: eligible > 0 ? returned / eligible : null };
}

/**
 * Sign-up → first habit → first valid check-in → 7/30-day return.
 * Incomplete observation windows are not failures: they are excluded from the
 * denominator and counted in `inProgress`.
 */
export function buildActivationFunnel(input: {
  accounts: readonly FunnelAccount[];
  through: string | Date;
  cohortWeek?: string | null;
}): ActivationFunnel {
  const throughMs = toMs(input.through);
  const cohort = input.cohortWeek ?? null;
  const accounts = input.accounts.filter((account) => {
    if (toMs(account.createdAt) >= throughMs) return false;
    if (cohort !== null && account.signupWeek !== cohort) return false;
    return true;
  });

  const registered = accounts.length;
  const firstHabitAccounts = accounts.filter(
    (account) => account.firstHabitAt != null && toMs(account.firstHabitAt) < throughMs
  );
  const firstHabitCount = firstHabitAccounts.length;
  const firstValidCheckInCount = firstHabitAccounts.filter(
    (account) =>
      firstObservedValidCheckInDate({
        validDates: account.firstValidCheckInDate ? [account.firstValidCheckInDate] : [],
        timezone: account.timezone,
        firstHabitAt: account.firstHabitAt,
        through: new Date(throughMs),
      }) != null
  ).length;

  return {
    cohortWeek: cohort,
    registered,
    firstHabit: {
      count: firstHabitCount,
      rate: registered > 0 ? firstHabitCount / registered : null,
    },
    firstValidCheckIn: {
      count: firstValidCheckInCount,
      rateFromRegistered: registered > 0 ? firstValidCheckInCount / registered : null,
      rateFromFirstHabit: firstHabitCount > 0 ? firstValidCheckInCount / firstHabitCount : null,
    },
    return7: returnWindowMetric(accounts, throughMs, 7),
    return30: returnWindowMetric(accounts, throughMs, 30),
  };
}

export interface CohortRetentionMetric {
  eligible: number;
  retained: number;
  inProgress: number;
  rate: number | null;
}

export interface SignupCohort {
  weekStart: string;
  size: number;
  week1: CohortRetentionMetric;
  week4: CohortRetentionMetric;
  later: CohortRetentionMetric;
  status: "complete" | "in_progress";
}

function retentionMetric(
  eligible: number,
  retained: number,
  inProgress: number
): CohortRetentionMetric {
  return {
    eligible,
    retained,
    inProgress,
    rate: eligible > 0 ? retained / eligible : null,
  };
}

/**
 * Signup cohorts grouped by UTC Monday signup week.
 * - Week 1: local days [S+1, S+7]
 * - Week 4: local days [S+22, S+28]
 * - Day 29+ (cumulative): local days [S+29, as-of date]
 *
 * A window only enters a denominator once every local day it needs has fully
 * elapsed; the account's current local day never completes a window and
 * incomplete cohorts are never treated as churn.
 */
export function buildSignupCohorts(input: {
  accounts: readonly FunnelAccount[];
  through: string | Date;
  maxCohorts?: number;
}): SignupCohort[] {
  const throughMs = toMs(input.through);
  const maxCohorts = input.maxCohorts ?? 12;
  const groups = new Map<string, FunnelAccount[]>();
  for (const account of input.accounts) {
    if (toMs(account.createdAt) >= throughMs) continue;
    const list = groups.get(account.signupWeek);
    if (list) list.push(account);
    else groups.set(account.signupWeek, [account]);
  }

  const cohorts: SignupCohort[] = [];
  for (const [weekStart, accounts] of groups) {
    let week1Eligible = 0;
    let week1Retained = 0;
    let week1InProgress = 0;
    let week4Eligible = 0;
    let week4Retained = 0;
    let week4InProgress = 0;
    let laterEligible = 0;
    let laterRetained = 0;
    let laterInProgress = 0;

    for (const account of accounts) {
      const start = localDateForInstant(account.createdAt, account.timezone);
      // Only fully elapsed account-local days are observed.
      const lastComplete = lastCompleteLocalDate(new Date(throughMs), account.timezone);
      const elapsed = daysBetween(start, lastComplete);

      if (elapsed >= 7) {
        week1Eligible += 1;
        if (
          hasMeaningfulDate(
            account.meaningfulDates,
            addDays(start, 1),
            addDays(start, 7),
            lastComplete
          )
        ) {
          week1Retained += 1;
        }
      } else {
        week1InProgress += 1;
      }

      if (elapsed >= 28) {
        week4Eligible += 1;
        if (
          hasMeaningfulDate(
            account.meaningfulDates,
            addDays(start, 22),
            addDays(start, 28),
            lastComplete
          )
        ) {
          week4Retained += 1;
        }
      } else {
        week4InProgress += 1;
      }

      if (elapsed >= 29) {
        laterEligible += 1;
        if (
          hasMeaningfulDate(
            account.meaningfulDates,
            addDays(start, 29),
            lastComplete,
            lastComplete
          )
        ) {
          laterRetained += 1;
        }
      } else {
        laterInProgress += 1;
      }
    }

    const week1 = retentionMetric(week1Eligible, week1Retained, week1InProgress);
    const week4 = retentionMetric(week4Eligible, week4Retained, week4InProgress);
    const later = retentionMetric(laterEligible, laterRetained, laterInProgress);
    cohorts.push({
      weekStart,
      size: accounts.length,
      week1,
      week4,
      later,
      status:
        week1.inProgress === 0 && week4.inProgress === 0 && later.inProgress === 0
          ? "complete"
          : "in_progress",
    });
  }

  cohorts.sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  return cohorts.slice(0, maxCohorts);
}

export interface FollowThroughHabitInput {
  habitId: string;
  habitName?: string;
  isActive: boolean;
  schedules: readonly HabitSchedule[];
  exceptions: readonly ScheduleException[];
  logs: readonly AccountHabitLog[];
  restoredDates?: Iterable<string>;
}

export interface FollowThroughWeek {
  weekStart: string;
  planned: number;
  completed: number;
  partial: number;
  missed: number;
  pending: number;
  rate: number | null;
}

export interface HabitFollowThroughSummary {
  weeks: FollowThroughWeek[];
  totals: {
    planned: number;
    completed: number;
    partial: number;
    missed: number;
    pending: number;
    rate: number | null;
  };
  habitsIncluded: number;
  archivedHabitsExcluded: number;
}

type FollowThroughAccumulator = {
  planned: number;
  completed: number;
  partial: number;
  missed: number;
  pending: number;
};

function finishFollowThrough(weekly: Map<string, FollowThroughAccumulator>): {
  weeks: FollowThroughWeek[];
  totals: HabitFollowThroughSummary["totals"];
} {
  const weeks: FollowThroughWeek[] = [...weekly.entries()]
    .filter(([, value]) => value.planned > 0 || value.pending > 0)
    .map(([weekStart, value]) => ({
      weekStart,
      planned: value.planned,
      completed: value.completed,
      partial: value.partial,
      missed: value.missed,
      pending: value.pending,
      rate: value.planned > 0 ? value.completed / value.planned : null,
    }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

  const totals = weeks.reduce<FollowThroughAccumulator>(
    (sum, week) => ({
      planned: sum.planned + week.planned,
      completed: sum.completed + week.completed,
      partial: sum.partial + week.partial,
      missed: sum.missed + week.missed,
      pending: sum.pending + week.pending,
    }),
    { planned: 0, completed: 0, partial: 0, missed: 0, pending: 0 }
  );

  return {
    weeks,
    totals: {
      ...totals,
      rate: totals.planned > 0 ? totals.completed / totals.planned : null,
    },
  };
}

/**
 * Planned vs completed scheduled opportunities per local week.
 *
 * Archived habits (`isActive = false`) are excluded because the habits table
 * has no archive timestamp to bound open-ended schedule versions; including
 * them would invent planned opportunities after archival. Skips, planned
 * breaks and ineligible-provenance logs never count as completed follow-through.
 *
 * `incompleteLocalDate` is the account-local day that has not finished yet.
 * Opportunities on that day with no log stay `pending`: they never count as
 * missed and are not part of the completed denominator. Missed opportunities
 * only exist once their account-local day has passed.
 */
export function summarizeFollowThrough(input: {
  habits: readonly FollowThroughHabitInput[];
  startDate: string;
  endDate: string;
  incompleteLocalDate?: string;
  weekStartsOn?: WeekStart;
}): HabitFollowThroughSummary {
  const weekStartsOn = input.weekStartsOn ?? 1;
  let habitsIncluded = 0;
  let archivedHabitsExcluded = 0;
  const weekly = new Map<string, FollowThroughAccumulator>();

  for (const habit of input.habits) {
    if (!habit.isActive) {
      archivedHabitsExcluded += 1;
      continue;
    }
    habitsIncluded += 1;

    const excludedDates = new Set<string>(habit.restoredDates ?? []);
    for (const log of habit.logs) {
      if (log.habitId !== habit.habitId) continue;
      if (log.isSkip === true || log.plannedBreak === true) {
        excludedDates.add(log.date);
      } else if (log.source === undefined || !isEligibleResolveSource(log.source)) {
        excludedDates.add(log.date);
      }
    }
    const logs = habit.logs.filter((log) => {
      if (log.habitId !== habit.habitId) return false;
      if (excludedDates.has(log.date)) return false;
      if (log.source === undefined || !isEligibleResolveSource(log.source)) return false;
      return true;
    });

    const opportunities = scheduledOpportunitiesForRange(
      [...habit.schedules],
      [...habit.exceptions],
      input.startDate,
      input.endDate,
      habit.habitId
    );
    const byWeek = new Map<string, typeof opportunities>();
    for (const opportunity of opportunities) {
      const weekStart = startOfWeekDate(opportunity.date, weekStartsOn);
      const list = byWeek.get(weekStart);
      if (list) list.push(opportunity);
      else byWeek.set(weekStart, [opportunity]);
    }

    const loggedKeys = new Set(
      logs.map((log) => `${log.habitId}|${log.date}|${log.occurrence ?? 1}`)
    );
    for (const [weekStart, weekOpportunities] of byWeek) {
      const scorable: typeof weekOpportunities = [];
      let pending = 0;
      for (const opportunity of weekOpportunities) {
        // Excluded opportunities (restored history, log-level skips/planned
        // breaks, ineligible-source records) are removed before the scorable
        // denominator is built; they are neither planned nor missed.
        if (excludedDates.has(opportunity.date)) continue;
        const onIncompleteDay =
          input.incompleteLocalDate !== undefined &&
          opportunity.date >= input.incompleteLocalDate;
        const key = `${opportunity.habitId}|${opportunity.date}|${opportunity.occurrence}`;
        if (onIncompleteDay && !loggedKeys.has(key)) {
          // The account's current local day has not finished yet: an
          // unfinished opportunity stays pending and is never missed.
          pending += 1;
          continue;
        }
        scorable.push(opportunity);
      }
      const summary = summarizeOpportunities([...logs], scorable);
      if (summary.scheduled === 0 && pending === 0) continue;
      const entry = weekly.get(weekStart) ?? {
        planned: 0,
        completed: 0,
        partial: 0,
        missed: 0,
        pending: 0,
      };
      entry.planned += summary.scheduled;
      entry.completed += summary.completed;
      entry.partial += summary.partial;
      entry.missed += summary.missed;
      entry.pending += pending;
      weekly.set(weekStart, entry);
    }
  }

  const { weeks, totals } = finishFollowThrough(weekly);
  return { weeks, totals, habitsIncluded, archivedHabitsExcluded };
}

export function mergeFollowThrough(
  parts: readonly HabitFollowThroughSummary[]
): HabitFollowThroughSummary {
  let habitsIncluded = 0;
  let archivedHabitsExcluded = 0;
  const weekly = new Map<string, FollowThroughAccumulator>();

  for (const part of parts) {
    habitsIncluded += part.habitsIncluded;
    archivedHabitsExcluded += part.archivedHabitsExcluded;
    for (const week of part.weeks) {
      const entry = weekly.get(week.weekStart) ?? {
        planned: 0,
        completed: 0,
        partial: 0,
        missed: 0,
        pending: 0,
      };
      entry.planned += week.planned;
      entry.completed += week.completed;
      entry.partial += week.partial;
      entry.missed += week.missed;
      entry.pending += week.pending;
      weekly.set(week.weekStart, entry);
    }
  }

  const { weeks, totals } = finishFollowThrough(weekly);
  return { weeks, totals, habitsIncluded, archivedHabitsExcluded };
}

export interface RewardTransactionInput {
  kind: string;
  source?: string | null;
  amount: number;
  day: string;
}

export interface RewardAchievementInput {
  code: string;
  day: string;
}

export type RewardTransactionKind = "earn" | "reversal" | "adjustment";

export interface RewardTransactionRow {
  day: string;
  kind: RewardTransactionKind;
  description: string;
  amount: number;
}

export interface RewardsSummary {
  habitEarn: {
    grossEarned: number;
    reversed: number;
    adjustments: number;
    netEarned: number;
    earnCount: number;
    reversalCount: number;
  };
  transactions: RewardTransactionRow[];
  milestoneEarn: { state: "not_instrumented"; note: string };
  spending: { state: "not_instrumented"; note: string };
  achievements: {
    total: number;
    byCode: { code: string; name: string; count: number }[];
  };
  trend: { day: string; habitNet: number; achievements: number }[];
}

/**
 * Read-only rewards reporting. Owner perk credits appear in ledger activity
 * but are not habit earnings. Spending/refunds and milestones are not inferred.
 */
export function summarizeRewards(input: {
  transactions: readonly RewardTransactionInput[];
  achievements: readonly RewardAchievementInput[];
  startDay: string;
  endDay: string;
}): RewardsSummary {
  const transactions = input.transactions.filter(
    (transaction) => transaction.day >= input.startDay && transaction.day <= input.endDay
  );
  const achievements = input.achievements.filter(
    (achievement) => achievement.day >= input.startDay && achievement.day <= input.endDay
  );

  let grossEarned = 0;
  let reversed = 0;
  let adjustments = 0;
  let earnCount = 0;
  let reversalCount = 0;
  const ledgerRows: RewardTransactionRow[] = [];
  const trendByDay = new Map<string, { habitNet: number; achievements: number }>();
  const ensureDay = (day: string) => {
    let entry = trendByDay.get(day);
    if (!entry) {
      entry = { habitNet: 0, achievements: 0 };
      trendByDay.set(day, entry);
    }
    return entry;
  };

  for (const transaction of transactions) {
    switch (transaction.kind) {
      case "earn":
        grossEarned += transaction.amount;
        earnCount += 1;
        ledgerRows.push({
          day: transaction.day,
          kind: "earn",
          description: "Habit completed",
          amount: transaction.amount,
        });
        ensureDay(transaction.day).habitNet += transaction.amount;
        break;
      case "reversal":
        reversed += -transaction.amount;
        reversalCount += 1;
        ledgerRows.push({
          day: transaction.day,
          kind: "reversal",
          description: "Habit completion reversed",
          amount: transaction.amount,
        });
        ensureDay(transaction.day).habitNet += transaction.amount;
        break;
      case "adjustment": {
        const isPerkCredit = transaction.source === "owner_perk";
        ledgerRows.push({
          day: transaction.day,
          kind: "adjustment",
          description: isPerkCredit
            ? "Owner perk credit (not habit earnings)"
            : "Balance adjustment",
          amount: transaction.amount,
        });
        const day = ensureDay(transaction.day);
        if (!isPerkCredit) {
          adjustments += transaction.amount;
          day.habitNet += transaction.amount;
        }
        break;
      }
      default:
        // Spending/refund and future kinds are not interpreted as habit earning.
        ensureDay(transaction.day);
        break;
    }
  }

  const counts = new Map<string, number>();
  for (const achievement of achievements) {
    counts.set(achievement.code, (counts.get(achievement.code) ?? 0) + 1);
    ensureDay(achievement.day).achievements += 1;
  }

  const byCode = [...counts.entries()]
    .map(([code, count]) => ({
      code,
      name: achievementDefinitionFor(code)?.name ?? code,
      count,
    }))
    .sort((a, b) => {
      const aDefinition = achievementDefinitionFor(a.code);
      const bDefinition = achievementDefinitionFor(b.code);
      if (aDefinition && bDefinition) return aDefinition.sortOrder - bDefinition.sortOrder;
      if (aDefinition) return -1;
      if (bDefinition) return 1;
      return a.code.localeCompare(b.code);
    });

  return {
    habitEarn: {
      grossEarned,
      reversed,
      adjustments,
      netEarned: grossEarned - reversed + adjustments,
      earnCount,
      reversalCount,
    },
    transactions: [...ledgerRows].sort((a, b) => a.day.localeCompare(b.day)),
    milestoneEarn: {
      state: "not_instrumented",
      note: "Milestones do not write RESOLVE in the current ledger.",
    },
    spending: {
      state: "not_instrumented",
      note: "Redemption and spending are not implemented; ledger spend rows are not interpreted here.",
    },
    achievements: {
      total: byCode.reduce((sum, item) => sum + item.count, 0),
      byCode,
    },
    trend: [...trendByDay.entries()]
      .map(([day, value]) => ({
        day,
        habitNet: value.habitNet,
        achievements: value.achievements,
      }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}

export const ACCOUNT_METRIC_DEFINITIONS = {
  validCheckIn:
    "A valid check-in is a fully completed habit-day whose required occurrences all have an eligible source (manual, timer, focus, journal, reading). Restored days, skips, planned breaks, import and system logs never count.",
  activationTerminology:
    "Historical habit logs are every recorded log row, including partial days, skips, planned breaks, restored history and ineligible sources. Activation counts provenance-valid habit-days only: the day is fully completed and every required occurrence carries an eligible source, so a first valid check-in is never inferred from raw habit-log history. A first valid check-in only counts when it falls on or after the account-local date of the account's first habit and on or before the observed through date.",
  meaningfulActivity:
    "Meaningful activity is a valid habit check-in, a completed task, a completed focus session, or a reading session on that account's local day. Browser and page-view data are never used.",
  returnWindow:
    "7-day and 30-day returns look for meaningful activity on a later account-local day within 1–7 (or 1–30) days of the first valid check-in. A window only enters the denominator once every local day in it has fully elapsed; the account's current local day is never treated as a completed observation day, so incomplete windows stay in progress and are never counted as churn.",
  cumulative:
    "The activation funnel and signup cohorts are cumulative through the reporting as-of date and are not bounded by the selected period start; the period selector only changes the as-of date.",
  cohortWindow:
    "Signup cohorts group accounts by UTC signup week (the UTC Monday of signup; only Monday cohort keys are accepted). Week 1 covers local days 1–7 after signup, week 4 covers days 22–28, and \"Day 29+ (cumulative)\" covers day 29 through the as-of date. A metric only enters a cohort's denominator once every local day it needs has fully elapsed; in-progress cohorts are shown separately and are never counted as churn.",
  followThrough:
    "Follow-through compares completed scheduled opportunities with planned ones using effective-dated schedules and exceptions. Rest days, skips and planned breaks are never missed; week boundaries follow each account's local week start. Only fully elapsed account-local days can be missed: opportunities on the current local day stay pending until that day ends. Archived habits are excluded because the habits table records no archival date, so an archived habit's schedule cannot be bounded without inventing planned days; the excluded habit count is reported next to the figures. Log-level skips, planned breaks, restored history and ineligible-source records are excluded from both planned and missed opportunities.",
  accountRef:
    "Account references are URL-safe Base64URL encodings of a user id. They are reversible, not encrypted: they keep raw user ids out of URLs and provide no confidentiality or authorization. The owner console may show account name/email/avatar to the authorized owner, but never raw user ids or secrets. Every profile read is still gated by requirePlatformOwner() on the server and audit-logged.",
  rewards:
    "Rewards report read-only authoritative ledger and achievement records. Milestones do not write RESOLVE, and spending or redemption is not instrumented, so those values are never inferred. Habit net earnings include signed balance adjustments. Owner perk credits appear in ledger activity and the wallet but do not count toward habit adjustments or earnings.",
} as const;
