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

/**
 * Continue active habits whose newest version ended in the previous calendar
 * month. The continuation begins today without backfilling missed days, and
 * keeps the original anchor so weekly and interval rhythms do not shift.
 * Habits with an open-ended or future version are left untouched.
 */
export function planScheduleCarryover({
  habits,
  schedules,
  today,
}: {
  habits: Habit[];
  schedules: HabitSchedule[];
  today: string;
}): ScheduleCarryoverSeed[] {
  const seeds: ScheduleCarryoverSeed[] = [];
  const monthStart = `${today.slice(0, 7)}-01`;
  const previousMonth = addDays(monthStart, -1).slice(0, 7);

  for (const habit of habits) {
    if (!habit.isActive) continue;

    const versions = schedules.filter((schedule) => schedule.habitId === habit.id);
    if (versions.length === 0) continue;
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
