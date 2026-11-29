import { monthlyCompletionRate } from "./calculations";
import {
  daysInMonth,
  formatDateKey,
  isExceptionDate,
  parseDateKey,
  scheduledOpportunitiesForRange,
  summarizeOpportunities,
} from "./schedule";
import type {
  Habit,
  HabitLog,
  HabitSchedule,
  HabitStatus,
  ScheduleException,
} from "./types";

/** Visual states only. `excused` is a skip/break and is never scored as partial. */
export type RhythmCellStatus = "complete" | "partial" | "missed" | "excused" | "open";

export interface RhythmCell {
  date: string;
  day: number;
  status: RhythmCellStatus;
}

export interface RhythmHabit {
  id: string;
  name: string;
  color: string;
  /** One entry per calendar day; null means nothing scheduled, logged, or excused. */
  cells: Array<RhythmCell | null>;
  rate: number;
  scoredOpportunities: number;
  completedDays: number;
}

export interface RhythmWheel {
  month: string;
  days: number[];
  habits: RhythmHabit[];
  /** Average of per-habit monthly rates, matching the dashboard's monthly score. */
  rate: number;
}

export interface BuildRhythmWheelInput {
  month: string;
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
}

function highestStatus(logs: HabitLog[]): HabitStatus | undefined {
  return logs.reduce<HabitStatus | undefined>((current, log) => {
    if (current === undefined || log.status > current) return log.status;
    return current;
  }, undefined);
}

/**
 * Project scheduled opportunities, saved check-ins, and excused dates into the
 * read-only monthly wheel. This is presentation data: it changes nothing.
 */
export function buildRhythmWheel(input: BuildRhythmWheelInput): RhythmWheel {
  const { month, habits, logs, schedules, exceptions } = input;
  const { year, month: monthNumber } = parseDateKey(`${month}-01`);
  const dayCount = daysInMonth(year, monthNumber);
  const dates = Array.from({ length: dayCount }, (_, index) =>
    formatDateKey(year, monthNumber, index + 1)
  );
  const monthStart = dates[0] ?? `${month}-01`;
  const monthEnd = dates[dates.length - 1] ?? `${month}-31`;
  const monthLogs = logs.filter((log) => log.date.startsWith(`${month}-`));

  const monthHabits = habits.filter(
    (habit) =>
      habit.isActive &&
      (schedules.some(
        (schedule) =>
          schedule.habitId === habit.id &&
          schedule.effectiveFrom <= monthEnd &&
          (!schedule.effectiveTo || schedule.effectiveTo >= monthStart)
      ) ||
        monthLogs.some((log) => log.habitId === habit.id))
  );

  const rings = monthHabits.map((habit): RhythmHabit => {
    const habitLogs = monthLogs.filter((log) => log.habitId === habit.id);
    const habitExceptions = exceptions.filter((exception) => exception.habitId === habit.id);
    const opportunities = scheduledOpportunitiesForRange(
      schedules,
      exceptions,
      monthStart,
      monthEnd,
      habit.id
    );
    const scheduledDates = [...new Set(opportunities.map((opportunity) => opportunity.date))];
    const scheduledDateSet = new Set(scheduledDates);
    const statusByDate = new Map<string, HabitStatus>();
    for (const date of scheduledDateSet) {
      const status = highestStatus(habitLogs.filter((log) => log.date === date));
      if (status !== undefined) statusByDate.set(date, status);
    }

    const cells = dates.map((date, index): RhythmCell | null => {
      if (isExceptionDate(habitExceptions, date)) {
        return { date, day: index + 1, status: "excused" };
      }
      const status = statusByDate.get(date);
      if (status === 1) return { date, day: index + 1, status: "complete" };
      if (status === 0.5) return { date, day: index + 1, status: "partial" };
      if (status === 0) return { date, day: index + 1, status: "missed" };
      if (scheduledDateSet.has(date)) return { date, day: index + 1, status: "open" };
      return null;
    });

    const summary = summarizeOpportunities(habitLogs, opportunities);
    return {
      id: habit.id,
      name: habit.name,
      color: habit.color,
      cells,
      rate: summary.completionRate,
      scoredOpportunities: summary.scheduled,
      completedDays: cells.filter((cell) => cell?.status === "complete").length,
    };
  });

  return {
    month,
    days: dates.map((_, index) => index + 1),
    habits: rings,
    rate: monthlyCompletionRate(
      rings.filter((ring) => ring.scoredOpportunities > 0).map((ring) => ring.rate)
    ),
  };
}
