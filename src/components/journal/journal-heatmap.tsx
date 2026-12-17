"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { JournalHeatmapDay, JournalYearSummary } from "@/domain/journal";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;
const CELL_SIZE = 12;
const CELL_GAP = 3;
const WEEK_STEP = CELL_SIZE + CELL_GAP;
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
const LEVEL_CLASS: readonly string[] = [
  "bg-[#EAE6D9] dark:bg-[#26261F]",
  "bg-[#D7E2BE] dark:bg-[#34452A]",
  "bg-[#AFC487] dark:bg-[#4A6436]",
  "bg-[#77974A] dark:bg-[#6E9149]",
  "bg-[#486628] dark:bg-[#9BC06A]",
];

export interface JournalHeatmapProps {
  summary: JournalYearSummary;
  selectedYear: number;
  onYearChange: (year: number) => void;
  onSelectDate: (date: string, hasEntries: boolean) => void;
  onSelectMonth: (month: string) => void;
  mode: "desktop" | "mobile";
}

interface HeatCell {
  date: string;
  day: JournalHeatmapDay | null;
  interactive: boolean;
}

type WeekColumn = Array<HeatCell | null>;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateKeyFromMs(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function dateKeyToMs(key: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function localTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function formatFullDate(key: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatShortDate(key: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function buildWeeks(days: readonly JournalHeatmapDay[], year: number): WeekColumn[] {
  const dayMap = new Map(days.map((day) => [day.date, day]));
  const firstMs = Date.UTC(year, 0, 1);
  const lastMs = Date.UTC(year, 11, 31);
  const startMs = firstMs - new Date(firstMs).getUTCDay() * DAY_MS;
  const endMs = lastMs + (6 - new Date(lastMs).getUTCDay()) * DAY_MS;
  const weeks: WeekColumn[] = [];
  for (let weekStart = startMs; weekStart <= endMs; weekStart += 7 * DAY_MS) {
    const column: WeekColumn = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const ms = weekStart + offset * DAY_MS;
      const key = dateKeyFromMs(ms);
      if (key.startsWith(`${year}-`)) {
        column.push({ date: key, day: dayMap.get(key) ?? null, interactive: true });
      } else {
        column.push(null);
      }
    }
    weeks.push(column);
  }
  return weeks;
}

function cellAriaLabel(cell: HeatCell): string {
  const dateLabel = formatFullDate(cell.date);
  const count = cell.day?.entryCount ?? 0;
  if (count <= 0) return `${dateLabel}, no entries`;
  const wordCount = cell.day?.wordCount ?? 0;
  return `${dateLabel}, ${count} ${count === 1 ? "entry" : "entries"}, ${wordCount} ${
    wordCount === 1 ? "word" : "words"
  }`;
}

function cellTooltip(cell: HeatCell): string {
  const count = cell.day?.entryCount ?? 0;
  const words = cell.day?.wordCount ?? 0;
  return `${formatShortDate(cell.date)} · ${count} ${count === 1 ? "entry" : "entries"} · ${words} ${
    words === 1 ? "word" : "words"
  }`;
}

export function JournalHeatmap({
  summary,
  selectedYear,
  onYearChange,
  onSelectDate,
  onSelectMonth,
  mode,
}: JournalHeatmapProps) {
  const todayKey = useMemo(() => localTodayKey(), []);
  const weeks = useMemo(() => buildWeeks(summary.days, summary.year), [summary.days, summary.year]);

  const interactiveDates = useMemo(
    () => summary.days.filter((day) => day.date <= todayKey).map((day) => day.date),
    [summary.days, todayKey],
  );
  const interactiveSet = useMemo(() => new Set(interactiveDates), [interactiveDates]);
  const firstInteractive = interactiveDates[0] ?? "";
  const lastInteractive = interactiveDates[interactiveDates.length - 1] ?? "";

  const defaultFocus = useMemo(() => {
    if (todayKey.startsWith(`${summary.year}-`) && interactiveSet.has(todayKey)) return todayKey;
    if (lastInteractive) return lastInteractive;
    return summary.days[0]?.date ?? `${summary.year}-01-01`;
  }, [interactiveSet, lastInteractive, summary.days, summary.year, todayKey]);

  const [focusDate, setFocusDate] = useState(defaultFocus);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const scrollerRef = useRef<HTMLDivElement>(null);

  const activeFocusDate = interactiveSet.has(focusDate) ? focusDate : defaultFocus;

  useEffect(() => {
    if (mode !== "mobile") return;
    const element = scrollerRef.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [mode, selectedYear, summary.year, weeks.length]);

  const monthMarks = useMemo(
    () =>
      MONTH_NAMES.map((name, index) => {
        const prefix = `${summary.year}-${pad2(index + 1)}-`;
        const weekIndex = weeks.findIndex((week) =>
          week.some((cell) => cell != null && cell.date.startsWith(prefix)),
        );
        if (weekIndex < 0) return null;
        return {
          month: `${summary.year}-${pad2(index + 1)}`,
          label: name.slice(0, 3),
          weekIndex,
        };
      }).filter((mark): mark is { month: string; label: string; weekIndex: number } => mark !== null),
    [summary.year, weeks],
  );

  const gridWidth = weeks.length * WEEK_STEP - CELL_GAP;

  function handleGridKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const deltas: Record<string, number> = {
      ArrowLeft: -7,
      ArrowRight: 7,
      ArrowUp: -1,
      ArrowDown: 1,
    };
    const delta = deltas[event.key];
    if (delta === undefined) return;
    const target = event.target instanceof HTMLElement ? event.target.closest("button[data-date]") : null;
    const base = target?.getAttribute("data-date") ?? activeFocusDate;
    const baseMs = dateKeyToMs(base);
    const minMs = dateKeyToMs(firstInteractive);
    const maxMs = dateKeyToMs(lastInteractive);
    if (!Number.isFinite(baseMs) || !Number.isFinite(minMs) || !Number.isFinite(maxMs)) return;
    event.preventDefault();
    const nextMs = Math.min(maxMs, Math.max(minMs, baseMs + delta * DAY_MS));
    const nextKey = dateKeyFromMs(nextMs);
    if (!interactiveSet.has(nextKey)) return;
    setFocusDate(nextKey);
    cellRefs.current.get(nextKey)?.focus();
  }

  function handleMonthClick(month: string) {
    onSelectMonth(month);
  }

  const yearOptions = useMemo(() => {
    const years = new Set<number>([selectedYear, summary.year, ...summary.availableYears]);
    return [...years].sort((a, b) => b - a);
  }, [selectedYear, summary.availableYears, summary.year]);

  const yearSwitcher =
    summary.availableYears.length > 1 ? (
      <label className="inline-flex min-h-11 items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="sr-only">Select year</span>
        <select
          aria-label="Select year"
          value={selectedYear}
          onChange={(event) => onYearChange(Number(event.target.value))}
          className="min-h-11 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {yearOptions.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </label>
    ) : null;

  const freezeNotice = summary.recentFreezeNotice ? (
    <p className="rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 px-3 py-2 text-xs leading-relaxed text-[#7A5C0E] dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10 dark:text-[#F2C744]">
      {summary.recentFreezeNotice}
    </p>
  ) : null;

  const legend = (
    <div className="flex items-center gap-1.5 text-[0.625rem] font-medium text-muted-foreground" aria-hidden="true">
      <span>Less</span>
      {LEVEL_CLASS.map((levelClass, index) => (
        <span key={index} className={cn("size-3 rounded-[2px]", levelClass)} />
      ))}
      <span>More</span>
    </div>
  );

  const busiest = [...summary.months].sort((a, b) => b.entries - a.entries)[0];
  const busiestMonthIndex = busiest ? Number(busiest.month.slice(5, 7)) - 1 : -1;
  const busiestMonthName = MONTH_NAMES[busiestMonthIndex];

  const srSummary = (
    <p className="sr-only">
      {summary.year}: {summary.totalEntries} {summary.totalEntries === 1 ? "entry" : "entries"}, current
      streak {summary.currentStreak} {summary.currentStreak === 1 ? "day" : "days"}, longest streak{" "}
      {summary.longestStreak} {summary.longestStreak === 1 ? "day" : "days"}.
      {busiest && busiest.entries > 0 && busiestMonthName
        ? ` Busiest month: ${busiestMonthName} with ${busiest.entries} ${
            busiest.entries === 1 ? "entry" : "entries"
          }.`
        : ""}
    </p>
  );

  function renderGrid() {
    return (
      <TooltipProvider delayDuration={150}>
        <div
          ref={scrollerRef}
          className={cn(
            "min-w-0 w-full max-w-full overflow-x-auto overscroll-x-contain pb-1",
            mode === "mobile" && "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          )}
        >
          <div className="relative" style={{ width: gridWidth, paddingTop: "2.75rem" }}>
            {monthMarks.map((mark) => (
              <button
                key={mark.month}
                type="button"
                onClick={() => handleMonthClick(mark.month)}
                style={{ left: mark.weekIndex * WEEK_STEP }}
                className="absolute top-0 inline-flex min-h-11 items-center rounded-md px-1 text-[0.6875rem] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                aria-label={`Open ${MONTH_NAMES[Number(mark.month.slice(5, 7)) - 1]} entries`}
              >
                {mark.label}
              </button>
            ))}
            <div
              className="flex items-start gap-[3px]"
              role="grid"
              aria-label={`Journal heatmap for ${summary.year}`}
              onKeyDown={handleGridKeyDown}
            >
              {weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="flex flex-col gap-[3px]" role="row">
                  {week.map((cell, rowIndex) => {
                    if (!cell) {
                      return (
                        <div
                          key={`${weekIndex}-${rowIndex}`}
                          style={{ width: CELL_SIZE, height: CELL_SIZE }}
                          aria-hidden="true"
                        />
                      );
                    }
                    const isFuture = cell.date > todayKey;
                    const isInteractive = cell.interactive && !isFuture && interactiveSet.has(cell.date);
                    const level = isInteractive ? (cell.day?.level ?? 0) : 0;
                    const frozen = isInteractive && Boolean(cell.day?.isFrozen);
                    const baseClass = cn(
                      "rounded-[2px]",
                      LEVEL_CLASS[level],
                      frozen &&
                        "outline-1 outline-dashed outline-offset-[-1px] outline-[#7A5C0E] dark:outline-[#F2C744]",
                    );
                    if (!isInteractive) {
                      return (
                        <div
                          key={cell.date}
                          role="gridcell"
                          aria-hidden="true"
                          style={{ width: CELL_SIZE, height: CELL_SIZE }}
                          className={cn(baseClass, "opacity-60")}
                        />
                      );
                    }
                    const label = cellAriaLabel(cell);
                    return (
                      <div key={cell.date} role="gridcell" className="contents">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              data-date={cell.date}
                              ref={(element) => {
                                if (element) cellRefs.current.set(cell.date, element);
                                else cellRefs.current.delete(cell.date);
                              }}
                              tabIndex={cell.date === activeFocusDate ? 0 : -1}
                              aria-label={label}
                              onClick={() => onSelectDate(cell.date, (cell.day?.entryCount ?? 0) > 0)}
                              onFocus={() => setFocusDate(cell.date)}
                              style={{ width: CELL_SIZE, height: CELL_SIZE }}
                              className={cn(
                                baseClass,
                                "cursor-pointer transition-transform focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] motion-reduce:transition-none",
                              )}
                            />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="text-xs">
                            {cellTooltip(cell)}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </TooltipProvider>
    );
  }

  if (mode === "mobile") {
    return (
      <section
        aria-label="Your year"
        className="min-w-0 w-full max-w-full space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
      >
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[0.6875rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              Your year
            </h2>
            <p className="text-sm text-muted-foreground">
              {summary.totalEntries} {summary.totalEntries === 1 ? "entry" : "entries"}
            </p>
          </div>
          {yearSwitcher}
        </div>
        {freezeNotice}
        {renderGrid()}
        <p className="text-xs leading-relaxed text-muted-foreground">
          Tap a day to open it. Scroll for earlier weeks.
        </p>
        {srSummary}
      </section>
    );
  }

  return (
    <section
      aria-label="Your year"
      className="min-w-0 w-full max-w-full space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-serif text-xl leading-tight font-medium tracking-tight">
            {summary.year} · {summary.totalEntries} {summary.totalEntries === 1 ? "entry" : "entries"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Current streak {summary.currentStreak} {summary.currentStreak === 1 ? "day" : "days"} ·
            Longest {summary.longestStreak} · {summary.freezesRemaining}{" "}
            {summary.freezesRemaining === 1 ? "freeze" : "freezes"} left · Click a day to open it
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {yearSwitcher}
          {legend}
        </div>
      </div>
      {freezeNotice}
      {renderGrid()}
      {srSummary}
    </section>
  );
}

export default JournalHeatmap;
