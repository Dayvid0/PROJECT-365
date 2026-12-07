"use client";

import { useEffect, useRef } from "react";
import { format } from "date-fns";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { getMonthDayGrid } from "@/domain/calculations";
import { isExceptionDate, scheduledOpportunitiesForRange, summarizeOpportunities } from "@/domain/schedule";
import { CHECK_IN_STATUS_LABEL, gridDayAnchor, gridDayStatus } from "@/components/habits/grid-check-in";
import type { WeekStart } from "@/domain/types";
import type {
  Habit,
  HabitLog,
  HabitSchedule,
  HabitStatus,
  ScheduleException,
} from "@/domain/types";
import styles from "@/components/tracking/tracking.module.css";
import { cn } from "@/lib/utils";

function statusIcon(status: HabitStatus | undefined): string {
  if (status === 1) return "✔";
  if (status === 0.5) return "◐";
  if (status === 0) return "✗";
  return "–";
}

function statusTone(status: HabitStatus | undefined): string | undefined {
  if (status === 1) return styles.gridDone;
  if (status === 0.5) return styles.gridPartial;
  if (status === 0) return styles.gridMissed;
  return styles.gridNone;
}

function rateTone(rate: number | null): string | undefined {
  if (rate === null) return styles.gridNone;
  if (rate >= 0.7) return styles.gridDone;
  if (rate >= 0.4) return styles.gridPartial;
  return styles.gridMissed;
}

/** The calendar grid, adapted to responsive web. Adjacent-month days render muted and inert. */
export function HabitGridTable({
  month,
  weekStartsOn = 1,
  habits,
  logs,
  schedules,
  exceptions,
  selectedDate,
  onOpenCell,
}: {
  month: string;
  weekStartsOn?: WeekStart;
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  selectedDate?: string;
  onOpenCell: (habitId: string, date: string, trigger: HTMLButtonElement) => void;
}) {
  const selectedDay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    selectedDay.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [month, selectedDate]);

  const weeks = getMonthDayGrid(month, weekStartsOn);
  const monthDays = weeks.flat().filter((day) => format(day, "yyyy-MM") === month);
  const firstMonthDay = monthDays[0];
  const lastMonthDay = monthDays[monthDays.length - 1];
  const monthStart = firstMonthDay ? format(firstMonthDay, "yyyy-MM-dd") : `${month}-01`;
  const monthEnd = lastMonthDay ? format(lastMonthDay, "yyyy-MM-dd") : `${month}-31`;
  const shownHabits = new Set(habits.map(({ id }) => id));
  const opportunities = scheduledOpportunitiesForRange(
    schedules.filter(({ habitId }) => shownHabits.has(habitId)), exceptions, monthStart, monthEnd
  );

  const weeklyRates = weeks.map((week) => {
    const weekDates = new Set(week.map((day) => format(day, "yyyy-MM-dd")));
    const weekOpportunities = opportunities.filter((opportunity) => weekDates.has(opportunity.date));
    if (weekOpportunities.length === 0) return null;
    return summarizeOpportunities(logs, weekOpportunities).completionRate;
  });
  const overallRate = opportunities.length ? summarizeOpportunities(logs, opportunities).completionRate : null;

  return (
    <div className={cn("overflow-x-auto scroll-pl-40 rounded-lg border border-border bg-card", styles.gridFrame)}>
      <div className="min-w-max">
        <div className={cn("flex border-b border-border", styles.gridHead)}>
          <div className={cn("sticky left-0 z-10 w-40 shrink-0 border-r border-border bg-card px-3 py-2 text-xs font-semibold", styles.gridLabel)}>
            Habit
          </div>
          {weeks.map((week, index) => (
            <div
              key={index}
              className={cn("flex flex-col items-center px-1", index < weeks.length - 1 && "border-r border-border")}
            >
              <span className="py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Week {index + 1}
              </span>
              <div className="flex">
                {week.map((day) => {
                  const date = format(day, "yyyy-MM-dd");
                  const selected = date === selectedDate;
                  return (
                    <div
                      key={date}
                      ref={selected ? selectedDay : undefined}
                      id={gridDayAnchor(date)}
                      className={cn("w-11 text-center", selected && "rounded bg-accent text-foreground")}
                    >
                      <div className="text-[11px] font-semibold tabular">{format(day, "d")}</div>
                      <div className="text-[9px] text-muted-foreground">{format(day, "EEE").charAt(0)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="w-14 shrink-0 px-2 py-2 text-center text-xs font-semibold">%</div>
        </div>

        {habits.map((habit) => {
          const habitLogs = logs.filter((log) => log.habitId === habit.id);
          const habitExceptions = exceptions.filter((exception) => exception.habitId === habit.id);
          const scheduled = opportunities.filter(({ habitId }) => habitId === habit.id);
          const rate = scheduled.length ? summarizeOpportunities(habitLogs, scheduled).completionRate : null;
          const logsByDate = new Map<string, HabitLog[]>();
          for (const log of habitLogs) {
            const list = logsByDate.get(log.date) ?? [];
            list.push(log);
            logsByDate.set(log.date, list);
          }
          const occurrencesByDate = new Map<string, number[]>();
          for (const { date, occurrence } of scheduled) {
            const list = occurrencesByDate.get(date) ?? [];
            list.push(occurrence);
            occurrencesByDate.set(date, list);
          }
          return (
            <div key={habit.id} className="flex border-b border-border last:border-b-0">
              <Link
                href={`/app/habits/${habit.id}`}
                className={cn("sticky left-0 z-10 flex w-40 shrink-0 items-center gap-2 border-r border-border bg-card px-3 py-2 text-xs font-medium hover:bg-muted", styles.gridLabel)}
                title={`Open ${habit.name} details`}
              >
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.color }} />
                <span className="truncate">{habit.name}</span>
              </Link>
              {weeks.map((week, weekIndex) => (
                <div
                  key={weekIndex}
                  className={cn("flex items-center px-1", weekIndex < weeks.length - 1 && "border-r border-border")}
                >
                  {week.map((day) => {
                    const date = format(day, "yyyy-MM-dd");
                    const inMonth = format(day, "yyyy-MM") === month;
                    if (!inMonth) {
                      return (
                        <div
                          key={date}
                          className={cn(
                            "m-0.5 flex size-10 shrink-0 items-center justify-center rounded border border-border/40 bg-muted/40 text-[13px] font-bold text-muted-foreground/60"
                          )}
                          aria-hidden="true"
                        >
                          {format(day, "d")}
                        </div>
                      );
                    }
                    const dayLogs = logsByDate.get(date) ?? [];
                    const occurrences = occurrencesByDate.get(date) ?? [];
                    const excused = isExceptionDate(habitExceptions, date);
                    const status = gridDayStatus(occurrences, dayLogs);
                    const statusLabel = excused ? "Excused — not counted" : status === undefined
                      ? occurrences.length ? "No log" : "Not scheduled" : CHECK_IN_STATUS_LABEL[status];
                    const detail = excused || occurrences.length < 2 ? "" :
                      ` · ${dayLogs.filter((log) => log.status === 1 && occurrences.includes(log.occurrence ?? 1)).length} of ${occurrences.length} complete`;
                    const label = `${habit.name} on ${format(day, "MMM d")}: ${statusLabel}${detail}`;
                    return (
                      <button
                        key={date}
                        type="button"
                        onClick={(event) => onOpenCell(habit.id, date, event.currentTarget)}
                        aria-label={label}
                        aria-haspopup="dialog"
                        title={label}
                        className={cn(
                          "m-0.5 flex size-10 shrink-0 items-center justify-center rounded border text-[13px] font-bold transition-transform focus-visible:outline-2 focus-visible:outline-ring",
                          styles.gridCell,
                          excused ? styles.gridExcused : statusTone(status),
                          date === selectedDate && "outline-1 -outline-offset-1 outline-ring"
                        )}
                      >
                        {excused ? <TriangleAlert className="size-4" aria-hidden="true" /> : <span aria-hidden="true">{statusIcon(status)}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className={cn("flex w-14 shrink-0 items-center justify-center text-xs font-bold tabular", styles.gridCell, rateTone(rate))}>
                {rate === null ? "–" : `${Math.round(rate * 100)}%`}
              </div>
            </div>
          );
        })}

        <div className={cn("flex border-t border-border", styles.gridFoot)}>
          <div className={cn("sticky left-0 z-10 flex w-40 shrink-0 items-center border-r border-border px-3 py-2 text-xs font-semibold", styles.gridLabel)}>
            Weekly performance
          </div>
          {weeklyRates.map((rate, index) => (
            <div
              key={index}
              className={cn(
                "flex items-center justify-center px-1 py-2 text-xs font-bold tabular",
                index < weeklyRates.length - 1 && "border-r border-border"
              )}
              style={{ width: `${weeks[index]!.length * 2.75}rem` }}
            >
              <span className={cn("inline-flex min-w-10 items-center justify-center rounded px-1.5 py-0.5", rateTone(rate))}>
                {rate === null ? "–" : `${Math.round(rate * 100)}%`}
              </span>
            </div>
          ))}
          <div className={cn("flex w-14 shrink-0 items-center justify-center px-2 py-2 text-xs font-bold tabular", rateTone(overallRate))}>
            {overallRate === null ? "–" : `${Math.round(overallRate * 100)}%`}
          </div>
        </div>

      </div>
    </div>
  );
}
