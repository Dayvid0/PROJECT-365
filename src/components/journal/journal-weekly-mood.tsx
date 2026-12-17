"use client";

import { useMemo } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { JournalWeeklyMoodBar } from "@/domain/journal";
import { cn } from "@/lib/utils";

const WEEKDAY_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface JournalWeeklyMoodProps {
  bars: JournalWeeklyMoodBar[];
  count: 24 | 16;
  title?: string;
  compact?: boolean;
}

function parseDateKey(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatWeekLabel(weekStart: string): string {
  const date = parseDateKey(weekStart);
  if (!date) return weekStart;
  const month = WEEKDAY_MONTHS[date.getUTCMonth()] ?? "";
  return `${month} ${date.getUTCDate()}`;
}

function entryWord(count: number): string {
  return count === 1 ? "entry" : "entries";
}

function barEnergy(bar: JournalWeeklyMoodBar): number | null {
  const value = bar.avgEnergy ?? bar.averageEnergy;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function barHeightPercent(bar: JournalWeeklyMoodBar): number {
  const energy = barEnergy(bar);
  if (energy == null) return 8;
  const clamped = Math.min(5, Math.max(1, energy));
  return Math.round(12 + ((clamped - 1) / 4) * 88);
}

function barDescription(bar: JournalWeeklyMoodBar): string {
  const energy = barEnergy(bar);
  const week = formatWeekLabel(bar.weekStart);
  const energyText =
    energy == null ? "no energy recorded" : `average energy ${energy.toFixed(1)} of 5`;
  const moodText = bar.isMostlyAnxious ? ", mostly anxious" : "";
  return `Week of ${week}: ${bar.entryCount} ${entryWord(bar.entryCount)}, ${energyText}${moodText}`;
}

export function JournalWeeklyMood({
  bars,
  count,
  title = "Weekly mood",
  compact = false,
}: JournalWeeklyMoodProps) {
  const visibleBars = useMemo(() => bars.slice(-count), [bars, count]);

  return (
    <section
      aria-label={title}
      className={cn(
        "min-w-0 w-full max-w-full rounded-2xl border border-border/70 bg-card shadow-sm",
        compact ? "space-y-2 p-3" : "space-y-3 p-4 sm:p-5",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2
          className={cn(
            "min-w-0 font-serif font-medium tracking-tight",
            compact ? "text-base leading-tight" : "text-xl leading-tight",
          )}
        >
          {title}
        </h2>
        <span className="text-[0.6875rem] font-medium text-muted-foreground">
          Last {visibleBars.length} {visibleBars.length === 1 ? "week" : "weeks"}
        </span>
      </div>

      {visibleBars.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">No mood data yet.</p>
      ) : (
        <>
          <TooltipProvider delayDuration={150}>
            <div
              className={cn(
                "flex min-w-0 w-full items-end gap-1 overflow-hidden",
                compact ? "h-16" : "h-28",
              )}
              role="presentation"
            >
              {visibleBars.map((bar) => {
                const energy = barEnergy(bar);
                const height = barHeightPercent(bar);
                const quiet = bar.entryCount < 2;
                const amber = bar.isMostlyAnxious;
                const label = barDescription(bar);
                return (
                  <div key={bar.weekStart} className="flex h-full min-w-0 flex-1 items-end">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div
                          role="img"
                          aria-label={label}
                          tabIndex={0}
                          className="flex h-full w-full min-w-0 cursor-default items-end rounded-t-[3px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                        >
                          <span
                            style={{ height: `${height}%` }}
                            className={cn(
                              "block w-full min-w-[3px] rounded-t-[3px] transition-[height] duration-200 motion-reduce:transition-none",
                              amber
                                ? "bg-[#C88224] dark:bg-[#E0A34A]"
                                : energy == null
                                  ? "bg-border dark:bg-[#3A382E]"
                                  : "bg-[#77974A] dark:bg-[#9BC06A]",
                              quiet && "opacity-50",
                            )}
                          />
                        </div>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-56 text-xs">
                        {label}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                );
              })}
            </div>
          </TooltipProvider>

          <ul className="sr-only">
            {visibleBars.map((bar) => (
              <li key={bar.weekStart}>{barDescription(bar)}</li>
            ))}
          </ul>
        </>
      )}

      <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">
        Bar height is energy. Amber weeks were mostly Anxious.
      </p>
    </section>
  );
}

export default JournalWeeklyMood;
