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

/**
 * Leave no active habit unscheduled (owner, 2026-12-14: anything not
 * scheduled defaults to daily):
 * - An active habit with no schedule version at all gets a daily schedule
 *   starting today on its own target fields, in the owner's timezone.
 * - An active habit whose newest version already ended gets a continuation
 *   of that version starting today, keeping its cadence and anchor so
 *   weekly and interval rhythms do not shift.
 * Continuations begin today without backfilling missed days. Archived
 * habits, habits with an open-ended or still-current version, and habits
 * with a later version already scheduled are left untouched.
 */
export function planScheduleCarryover({
  habits,
  schedules,
  today,
  timezone,
}: {
  habits: Habit[];
  schedules: HabitSchedule[];
  today: string;
  timezone?: string;
}): ScheduleCarryoverSeed[] {
  const seeds: ScheduleCarryoverSeed[] = [];

  for (const habit of habits) {
    if (!habit.isActive) continue;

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
    if (!latestEnd || latestEnd >= today) continue;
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
