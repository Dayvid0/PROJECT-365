"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Grid3X3, ShieldCheck, TriangleAlert } from "lucide-react";
import { gridDateFromHash } from "@/components/habits/grid-check-in";
import { GridCheckInDialog } from "@/components/habits/grid-check-in-dialog";
import { HabitGridTable } from "@/components/habits/habit-grid-table";
import { MonthNav } from "@/components/habits/month-nav";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "@/components/tracking/tracking.module.css";
import { GridTableSkeleton } from "@/components/ui/page-skeletons";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { localDateForInstant } from "@/domain/schedule";
import type { WeekStart } from "@/domain/types";
import { useExternalClock } from "@/lib/hooks/use-external-clock";
import { useHabits, useLogs } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import { HabitsSectionNav } from "@/components/habits/habits-section-nav";
import { ShareWeekDialog } from "@/components/accountability/share-week-dialog";

const LEGEND = [
  { icon: "✔", label: "Done", tone: styles.swatchDone },
  { icon: "◐", label: "Partial", tone: styles.swatchPartial },
  { icon: "✗", label: "Missed", tone: styles.swatchMissed },
  { icon: <TriangleAlert className="size-3" />, label: "Excused — not counted", tone: styles.swatchExcused },
  { icon: "–", label: "No log", tone: styles.swatchNone },
] as const;

function subscribeToHash(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export default function GridPage() {
  const userId = useWorkspaceUserId();
  const [manualMonth, setManualMonth] = useState<string>();
  const [cell, setCell] = useState<{ habitId: string; date: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const { user, habits, schedules, exceptions, isLoading, isError, refetch } = useHabits(userId);
  const weekStartsOn: WeekStart = user?.weekStartsOn ?? 1;
  // Fragments keep the same cacheable Grid route when opening a date from Today.
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const selectedDate = gridDateFromHash(hash);
  const now = useExternalClock(60_000);
  const today = now === null ? undefined : localDateForInstant(new Date(now), user?.timezone ?? "UTC", 0);
  const month = manualMonth ?? (selectedDate ?? today)?.slice(0, 7) ?? "";
  const { logs, isLoading: logsLoading, isError: logsError, refetch: refetchLogs } = useLogs(userId, month, Boolean(month));
  // Previous month's logs distinguish in-use habits from long-abandoned
  // ones (owner, 2026-12-14): no logs this or last month, not created this
  // month, and no schedule starting this month means left behind.
  const previousMonth = !month ? "" : (() => {
    const [year, mon] = month.split("-").map(Number);
    return mon === 1 ? `${year! - 1}-12` : `${year}-${String(mon! - 1).padStart(2, "0")}`;
  })();
  const { logs: previousLogs, isLoading: previousLogsLoading } = useLogs(userId, previousMonth, Boolean(previousMonth));

  const activeHabits = habits.filter((habit) => habit.isActive);
  const monthHabits = activeHabits.filter((habit) => {
    const hasScheduleOverlap = schedules.some(
      (schedule) =>
        schedule.habitId === habit.id &&
        schedule.effectiveFrom <= `${month}-31` &&
        (!schedule.effectiveTo || schedule.effectiveTo >= `${month}-01`)
    );
    const hasLogThisMonth = logs.some((log) => log.habitId === habit.id && log.date.startsWith(`${month}-`));
    if (!hasScheduleOverlap && !hasLogThisMonth) return false;
    if (hasLogThisMonth) return true;
    if (previousLogs.some((log) => log.habitId === habit.id)) return true;
    if (habit.createdAt.slice(0, 7) === month) return true;
    return schedules.some(
      (schedule) =>
        schedule.habitId === habit.id &&
        schedule.effectiveTo === null &&
        schedule.effectiveFrom.slice(0, 7) === month
    );
  });

  const selectedHabit = cell?.date.startsWith(month) ? monthHabits.find(({ id }) => id === cell.habitId) : undefined;

  return (
    <div className={cn("space-y-5", styles.page)}>
      <HabitsSectionNav />
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>MONTH BY MONTH · YOUR GRID</span>
          <h1 ref={heading} tabIndex={-1} className={styles.title}>Habit grid</h1>
          <p className={styles.subtitle}>
            Open any cell to record a check-in, log a count or timer, or add a note. Excused days don&apos;t count toward scores.
          </p>
        </div>
        <div className={styles.actions}>
          <ShareWeekDialog userId={userId} />
          {month && <MonthNav month={month} onChange={setManualMonth} />}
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
            {month && <Button variant="outline" onClick={() => void refetchLogs()}>Retry logs</Button>}
          </CardContent>
        </Card>
      ) : isLoading || logsLoading || previousLogsLoading || !month ? (
        <Card role="status" aria-label="Loading grid">
          <CardContent className="pt-6"><GridTableSkeleton rows={8} /></CardContent>
        </Card>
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
            today={today}
            habits={monthHabits}
            logs={logs}
            schedules={schedules}
            exceptions={exceptions}
            selectedDate={(selectedDate ?? today)?.startsWith(month) ? selectedDate ?? today : undefined}
            onOpenCell={(habitId, date, trigger) => {
              opener.current = trigger;
              setCell({ habitId, date });
            }}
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
            Saved check-ins queue on this device when offline and sync on reconnect.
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
      <GridCheckInDialog
        userId={userId}
        today={today}
        selection={cell && selectedHabit ? { habit: selectedHabit, date: cell.date } : null}
        logs={logs} schedules={schedules} exceptions={exceptions}
        opener={opener} fallbackFocus={heading} onClose={() => setCell(null)}
      />
    </div>
  );
}
