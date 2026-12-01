"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import {
  clockFor,
  endOfLocalDay,
  evaluateReminder,
  type ReminderStatus,
  type ReminderSuppression,
} from "@/domain/reminders";
import { localDateForInstant } from "@/domain/schedule";
import type { HabitReminder, UserProfile } from "@/domain/types";
import { useExternalClock } from "@/lib/hooks/use-external-clock";
import { useHabits, useLogs } from "@/lib/hooks/use-workspace";

const CLOCK_INTERVAL_MS = 60_000;

/** Module-local so snooze/dismiss survive navigation but reset with the page session. */
const suppressions = new Map<string, ReminderSuppression>();
const listeners = new Set<() => void>();
let version = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return version;
}

function getServerSnapshot(): number {
  return 0;
}

function keyFor(userId: string, reminderId: string): string {
  return `${userId}:${reminderId}`;
}

function setSuppression(key: string, value: ReminderSuppression): void {
  suppressions.set(key, value);
  version += 1;
  for (const listener of listeners) listener();
}

function localDate(now: Date, timezone: string): string {
  try {
    return localDateForInstant(now, timezone, 0);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export const WAITING_STATES: ReminderStatus["state"][] = [
  "waiting",
  "snoozed",
  "dismissed",
  "complete",
  "wrong_day",
];

export interface ReminderCenterProfile {
  user: UserProfile | undefined;
  /** Local calendar date for the current instant, in the account timezone. */
  date: string | null;
  month: string | null;
  timezone: string;
  now: Date | null;
  clock: { minutes: number; label: string } | null;
  enabled: boolean;
}

export interface ReminderCenterResult {
  statuses: ReminderStatus[];
  dueCount: number;
  quietCount: number;
  waitingCount: number;
  offCount: number;
  profile: ReminderCenterProfile;
  reminders: HabitReminder[];
  suppressions: Record<string, ReminderSuppression>;
  snooze: (reminder: HabitReminder) => void;
  dismiss: (reminder: HabitReminder) => void;
  isLoading: boolean;
  isError: boolean;
}

/**
 * One honest view of in-app nudges. Reads the same bootstrap/logs queries as
 * Today, evaluates them against the account timezone, and keeps suppression
 * state local to this browser session. Nothing here delivers a notification.
 */
export function useReminderCenter(): ReminderCenterResult {
  const userId = useWorkspaceUserId();
  const {
    habits,
    reminders,
    user,
    isLoading: habitsLoading,
    isError: habitsError,
  } = useHabits(userId);
  const tick = useExternalClock(CLOCK_INTERVAL_MS);
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const now = useMemo(() => (tick === null ? null : new Date(tick)), [tick]);
  const timezone = user?.timezone || "UTC";
  const date = now ? localDate(now, timezone) : null;
  const month = date?.slice(0, 7) ?? "";
  const { logs, isLoading: logsLoading, isError: logsError } = useLogs(
    userId,
    month,
    month.length > 0
  );

  const habitNames = useMemo(
    () => new Map(habits.map((habit) => [habit.id, habit.name])),
    [habits]
  );
  const activeSuppressions = (() => {
    const result: Record<string, ReminderSuppression> = {};
    const prefix = `${userId}:`;
    for (const [key, value] of suppressions) {
      if (key.startsWith(prefix)) result[key.slice(prefix.length)] = value;
    }
    return result;
  })();

  const statuses = useMemo(() => {
    if (!now || !date || !user) return [];
    return reminders.map((reminder) => {
      const evaluated = evaluateReminder({
        reminder,
        habitName: habitNames.get(reminder.habitId) ?? "A habit",
        now,
        date,
        timezone,
        quietHoursStart: user.quietHoursStart,
        quietHoursEnd: user.quietHoursEnd,
        logs,
        suppression: activeSuppressions[reminder.id],
      });
      if (user.remindersEnabled) return evaluated;
      return {
        ...evaluated,
        state: "inactive" as const,
        detail: "Account reminders are off.",
        nextDueMinutes: null,
      };
    });
  }, [activeSuppressions, date, habitNames, logs, now, reminders, timezone, user]);

  const snooze = useCallback(
    (reminder: HabitReminder) => {
      const currentDate = date ?? localDate(new Date(), timezone);
      setSuppression(keyFor(userId, reminder.id), {
        kind: "snooze",
        date: currentDate,
        until: Date.now() + Math.max(0, reminder.snoozeMinutes) * 60_000,
      });
    },
    [date, timezone, userId]
  );

  const dismiss = useCallback(
    (reminder: HabitReminder) => {
      const currentDate = date ?? localDate(new Date(), timezone);
      setSuppression(keyFor(userId, reminder.id), {
        kind: "dismiss",
        date: currentDate,
        until: endOfLocalDay(new Date(), timezone),
      });
    },
    [date, timezone, userId]
  );

  const profile: ReminderCenterProfile = {
    user,
    date,
    month: month || null,
    timezone,
    now,
    clock: now ? clockFor(now, timezone) : null,
    enabled: Boolean(user?.remindersEnabled),
  };

  return {
    statuses,
    dueCount: statuses.filter((status) => status.state === "due").length,
    quietCount: statuses.filter((status) => status.state === "quiet").length,
    waitingCount: statuses.filter((status) => WAITING_STATES.includes(status.state)).length,
    offCount: statuses.filter((status) => status.state === "inactive").length,
    profile,
    reminders,
    suppressions: activeSuppressions,
    snooze,
    dismiss,
    isLoading: habitsLoading || logsLoading || now === null,
    isError: habitsError || logsError,
  };
}
