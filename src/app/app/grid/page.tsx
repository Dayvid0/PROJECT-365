"use client";

import { useState } from "react";
import Link from "next/link";
import { Grid3X3, ShieldCheck, TriangleAlert } from "lucide-react";
import { HabitGridTable } from "@/components/habits/habit-grid-table";
import { MonthNav } from "@/components/habits/month-nav";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "@/components/tracking/tracking.module.css";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toMonthString } from "@/domain/calculations";
import type { HabitStatus, WeekStart } from "@/domain/types";
import {
  useHabits,
  useLogs,
  useUpsertLogs,
  useCreateException,
  useDeleteException,
  useDeleteLog,
} from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

const LEGEND = [
  { icon: "✔", label: "Done", tone: styles.swatchDone },
  { icon: "◐", label: "Partial", tone: styles.swatchPartial },
  { icon: "✗", label: "Missed", tone: styles.swatchMissed },
  { icon: <TriangleAlert className="size-3" />, label: "Excused — not counted", tone: styles.swatchExcused },
  { icon: "–", label: "No log", tone: styles.swatchNone },
] as const;

export default function GridPage() {
  const userId = useWorkspaceUserId();
  const [month, setMonth] = useState(() => toMonthString(new Date()));
  const { user, habits, schedules, exceptions, isLoading, isError, refetch } = useHabits(userId);
  const weekStartsOn: WeekStart = user?.weekStartsOn ?? 1;
  const { logs, isLoading: logsLoading, isError: logsError, refetch: refetchLogs } = useLogs(userId, month);
  const upsertLogs = useUpsertLogs(userId);
  const createException = useCreateException(userId);
  const deleteException = useDeleteException(userId);
  const deleteLog = useDeleteLog(userId);

  const handleRemoveException = (exceptionId: string) => {
    void deleteException.mutateAsync(exceptionId);
  };

  /**
   * Excusing a missed day creates a one-day skip exception. The failed check-in
   * is cleared so that removing the excuse returns the cell to "no log" and the
   * cell cycle stays walkable.
   */
  const handleExcuse = async (habitId: string, date: string) => {
    try {
      await createException.mutateAsync({
        habitId,
        startDate: date,
        endDate: date,
        kind: "skip",
        reason: "Excused from the habit grid",
      });
    } catch {
      return;
    }

    const hasLog = logs.some(
      (log) => log.habitId === habitId && log.date === date && (log.occurrence ?? 1) === 1
    );
    if (!hasLog) return;
    try {
      await deleteLog.mutateAsync({ month, habitId, date, occurrence: 1, silent: true });
    } catch {
      // The exception already excuses the day; a leftover check-in does not count.
    }
  };

  const activeHabits = habits.filter((habit) => habit.isActive);
  const monthHabits = activeHabits.filter((habit) =>
    schedules.some(
      (schedule) =>
        schedule.habitId === habit.id &&
        schedule.effectiveFrom <= `${month}-31` &&
        (!schedule.effectiveTo || schedule.effectiveTo >= `${month}-01`)
    ) || logs.some((log) => log.habitId === habit.id && log.date.startsWith(`${month}-`))
  );

  const handleCellTap = (habitId: string, date: string, status: HabitStatus) => {
    upsertLogs.mutate({
      month,
      logs: [{ habitId, date, status, updatedAt: new Date().toISOString() }],
    });
  };

  return (
    <div className={cn("space-y-5", styles.page)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>MONTH BY MONTH · YOUR GRID</span>
          <h1 className={styles.title}>Habit grid</h1>
          <p className={styles.subtitle}>
            Every square is a real day; filled squares come from saved check-ins. Tap a cell to
            cycle: done → partial → missed → excused. Tap an excused day to clear it. Excused days
            don&apos;t count toward scores.
          </p>
        </div>
        <div className={styles.actions}>
          <MonthNav month={month} onChange={setMonth} />
        </div>
      </div>

      {isError || logsError ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle>Could not load the grid</CardTitle>
            <CardDescription>Your connection may be unavailable.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button onClick={() => void refetch()}>Retry habits</Button>
            <Button variant="outline" onClick={() => void refetchLogs()}>Retry logs</Button>
          </CardContent>
        </Card>
      ) : isLoading || logsLoading ? (
        <Card className="animate-pulse"><CardContent className="h-96" /></Card>
      ) : activeHabits.length === 0 ? (
        <Card className="border-border bg-card">
          <CardHeader className="items-center text-center">
            <Grid3X3 className="size-10 text-muted-foreground" />
            <CardTitle>No habits to track</CardTitle>
            <CardDescription>Add your first habit to start filling in the grid.</CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Button asChild>
              <Link href="/app/habits">+ Add your first habit</Link>
            </Button>
          </CardContent>
        </Card>
      ) : monthHabits.length === 0 ? (
        <Card className="border-border bg-card">
          <CardHeader className="items-center text-center">
            <Grid3X3 className="size-10 text-muted-foreground" />
            <CardTitle>No habits tracked in this month</CardTitle>
            <CardDescription>Switch months to review your imported history.</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <HabitGridTable
            month={month}
            weekStartsOn={weekStartsOn}
            habits={monthHabits}
            logs={logs}
            schedules={schedules}
            exceptions={exceptions}
            onCellTap={handleCellTap}
            onExcuse={handleExcuse}
            onRemoveException={handleRemoveException}
          />
          <div className={styles.legend} aria-label="Grid legend">
            {LEGEND.map((item) => (
              <span key={item.label} className={styles.legendItem}>
                <span className={cn(styles.swatch, item.tone)} aria-hidden="true">{item.icon}</span>
                {item.label}
              </span>
            ))}
          </div>
          <p className="text-center text-[11px] text-muted-foreground">
            Changes are saved immediately. If you&apos;re offline, they queue and sync on reconnect.
          </p>
          <p className={styles.privacyNote}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span>
              <strong>Private by default.</strong> Your grid is derived from your own check-ins
              and is not shared with partners or Circles. You choose what to share separately.
            </span>
          </p>
        </>
      )}
    </div>
  );
}
