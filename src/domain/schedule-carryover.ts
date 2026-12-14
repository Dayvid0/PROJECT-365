import { addDays } from "./schedule";
import type { CadenceKind, Habit, HabitSchedule } from "./types";

/**
 * The immutable parts of a new schedule version. A seed carries no id or
 * version number: the repository assigns those when it appends the row.
 */
export interface ScheduleCarryoverSeed {
  habitId: string;
  effectiveFrom: string;
  cadence: CadenceKind;
  weekdays: number[];
  timesPerWeek: number | null;
  intervalDays: number | null;
  monthDay: number | null;
  timesPerDay: number;
  targetValue: number | null;
  unit: string | null;
  targetDurationSeconds: number | null;
  dayStartMinute: number;
  timezone: string;
  anchorDate: string;
}

/** A habit counts as in-use when it was logged (or created) within this window. */
const RECENT_ACTIVITY_DAYS = 60;

/**
 * Whether a habit shows recent activity: a log within RECENT_ACTIVITY_DAYS
 * of `today`, or created within that window. Without a log map the caller
 * has no activity data and the habit is treated as in-use (legacy callers).
 */
function hasRecentActivity(
  habit: Habit,
  lastLogByHabitId: ReadonlyMap<string, string> | undefined,
  today: string
): boolean {
  if (!lastLogByHabitId) return true;
  const lastLog = lastLogByHabitId.get(habit.id);
  if (lastLog && lastLog >= addDays(today, -RECENT_ACTIVITY_DAYS)) return true;
  return habit.createdAt.slice(0, 10) >= addDays(today, -RECENT_ACTIVITY_DAYS);
}

/**
 * Give in-use active habits a schedule (owner, 2026-12-14: anything not
 * scheduled defaults to daily):
 * - An active habit with no schedule version at all gets a daily schedule
 *   starting today on its own target fields, in the owner's timezone.
 * - An active habit whose newest version ended last month gets a
 *   continuation of that version starting today (the month-boundary
 *   rollover), keeping its cadence and anchor so weekly and interval
 *   rhythms do not shift. Schedules that ended earlier are NOT revived:
 *   those habits were left behind, and resuming them resurfaced abandoned
 *   habits on the grid (owner, 2026-12-14).
 * Both only apply to habits with recent activity (see hasRecentActivity):
 * abandoned habits stay unscheduled and off the grid.
 * Continuations begin today without backfilling missed days. Archived
 * habits, habits with an open-ended or still-current version, and habits
 * with a later version already scheduled are left untouched.
 */
export function planScheduleCarryover({
  habits,
  schedules,
  today,
  timezone,
  lastLogByHabitId,
}: {
  habits: Habit[];
  schedules: HabitSchedule[];
  today: string;
  timezone?: string;
  lastLogByHabitId?: ReadonlyMap<string, string>;
}): ScheduleCarryoverSeed[] {
  const seeds: ScheduleCarryoverSeed[] = [];
  const monthStart = `${today.slice(0, 7)}-01`;
  const previousMonth = addDays(monthStart, -1).slice(0, 7);

  for (const habit of habits) {
    if (!habit.isActive) continue;

    if (!hasRecentActivity(habit, lastLogByHabitId, today)) continue;

    const versions = schedules.filter((schedule) => schedule.habitId === habit.id);
    if (versions.length === 0) {
      // Never scheduled: default to a daily schedule (owner, 2026-12-14).
      seeds.push({
        habitId: habit.id,
        effectiveFrom: today,
        cadence: "daily",
        weekdays: [],
        timesPerWeek: null,
        intervalDays: null,
        monthDay: null,
        timesPerDay: 1,
        targetValue: habit.targetValue,
        unit: habit.unit,
        targetDurationSeconds: habit.targetDurationSeconds,
        dayStartMinute: 0,
        timezone: timezone ?? "UTC",
        anchorDate: today,
      });
      continue;
    }
    // Any open-ended version already covers today and later dates.
    if (versions.some((schedule) => schedule.effectiveTo === null)) continue;

    const latest = versions.reduce((current, candidate) =>
      candidate.version > current.version ||
      (candidate.version === current.version && candidate.effectiveFrom > current.effectiveFrom)
        ? candidate
        : current
    );
    const latestEnd = latest.effectiveTo;
    if (!latestEnd || latestEnd.slice(0, 7) !== previousMonth) continue;
    // A version already starts beyond this one; do not bridge over it.
    if (versions.some((schedule) => schedule.effectiveFrom > latestEnd)) continue;

    seeds.push({
      habitId: habit.id,
      effectiveFrom: today,
      cadence: latest.cadence,
      weekdays: [...latest.weekdays],
      timesPerWeek: latest.timesPerWeek,
      intervalDays: latest.intervalDays,
      monthDay: latest.monthDay,
      timesPerDay: latest.timesPerDay,
      targetValue: latest.targetValue,
      unit: latest.unit,
      targetDurationSeconds: latest.targetDurationSeconds,
      dayStartMinute: latest.dayStartMinute,
      timezone: latest.timezone,
      anchorDate: latest.anchorDate,
    });
  }

  return seeds;
}

export interface ScheduleRetraction {
  scheduleId: string;
  habitId: string;
  /** End the version the day before it started, as if it never began. */
  effectiveTo: string;
}

/**
 * Undo heal-written schedules on abandoned habits (owner, 2026-12-14).
 * A version looks heal-written when it is the open-ended latest version
 * and either it starts more than a month after the previous version ended
 * (a resumed long-ended schedule) or it is the first version of an old
 * habit (a never-scheduled habit given its first schedule late). When
 * such a habit has no log near that start (within RECENT_ACTIVITY_DAYS
 * before it), it was left behind — end the version before it can keep
 * the habit on the grid. In-use habits, young habits' first schedules,
 * and ordinary superseding versions are never retracted. Without a log
 * map no activity judgement is possible and nothing is retracted.
 */
export function planScheduleRetractions({
  habits,
  schedules,
  lastLogByHabitId,
  today,
}: {
  habits: Habit[];
  schedules: HabitSchedule[];
  lastLogByHabitId: ReadonlyMap<string, string>;
  today: string;
}): ScheduleRetraction[] {
  const retractions: ScheduleRetraction[] = [];

  for (const habit of habits) {
    if (!habit.isActive) continue;

    const versions = schedules.filter((schedule) => schedule.habitId === habit.id);
    if (!versions.length) continue;
    const latest = versions.reduce((current, candidate) =>
      candidate.version > current.version ||
      (candidate.version === current.version && candidate.effectiveFrom > current.effectiveFrom)
        ? candidate
        : current
    );
    if (latest.effectiveTo !== null || latest.effectiveFrom > today) continue;

    const start = latest.effectiveFrom;
    const previous = versions
      .filter((schedule) => schedule.id !== latest.id && schedule.effectiveTo !== null && schedule.effectiveTo < start)
      .sort((a, b) => b.effectiveTo!.localeCompare(a.effectiveTo!))[0];
    const healWritten = previous
      ? previous.effectiveTo! < addDays(start, -32)
      : habit.createdAt.slice(0, 10) < addDays(start, -30);
    if (!healWritten) continue;

    const lastLog = lastLogByHabitId.get(habit.id);
    if (previous) {
      // A resumed schedule after a >1-month gap is heal-written when the habit
      // had no log after the previous version ended (i.e. stayed silent across
      // the gap). Using a 60-day window missed habits whose previous version
      // ended 47 days ago (e.g. Oct 28 -> Dec 14) with logs in late October.
      if (lastLog && lastLog > previous.effectiveTo!) continue;
    } else if (lastLog && lastLog >= addDays(start, -RECENT_ACTIVITY_DAYS)) {
      continue;
    }

    retractions.push({
      scheduleId: latest.id,
      habitId: habit.id,
      effectiveTo: addDays(start, -1),
    });
  }
  return retractions;
}
