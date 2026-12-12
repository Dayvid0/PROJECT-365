"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, LockKeyhole, Sparkles } from "lucide-react";
import { WeeklyReflectionJournal } from "@/components/analytics/weekly-reflection-journal";
import styles from "@/components/trust/trust.module.css";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatPercent } from "@/domain/calculations";
import {
  planFitHabitIds,
  shiftWeekStart,
  weekEndFor,
  weekStartFor,
} from "@/domain/weekly-review";
import { sendUsageEvent } from "@/lib/platform-analytics-client";
import { useWeeklyReview } from "@/lib/hooks/use-weekly-review";
import { cn } from "@/lib/utils";

function shortDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function deltaLabel(delta: number | null): string {
  if (delta === null) return "No prior schedule to compare";
  const rounded = Math.round(delta);
  if (rounded === 0) return "Same as last week";
  return `${rounded > 0 ? "+" : ""}${rounded} pts vs last week`;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.metric}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>{value}</div>
    </div>
  );
}

export function WeeklyReviewPanel({ userId }: { userId: string }) {
  const [currentWeekStart] = useState(() =>
    weekStartFor(new Date().toISOString().slice(0, 10))
  );
  const [week, setWeek] = useState(currentWeekStart);
  const { data, isLoading, isError } = useWeeklyReview(userId, week);
  const review = data?.review;
  const panel = useRef<HTMLDivElement>(null);
  const lastOpened = useRef<string | null>(null);
  useEffect(() => {
    if (!review || !panel.current || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    function opened() {
      if (!visible || document.visibilityState !== "visible" || lastOpened.current === week) return;
      if (sendUsageEvent({ name: "weekly_review_opened" })) lastOpened.current = week;
    }
    const observer = new IntersectionObserver(([entry]) => { visible = !!entry?.isIntersecting; opened(); });
    observer.observe(panel.current);
    document.addEventListener("visibilitychange", opened);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", opened); };
  }, [review, week]);
  const planFitIds = review ? planFitHabitIds(review) : [];

  const earliestWeek = shiftWeekStart(currentWeekStart, -52);
  const canGoBack = week > earliestWeek;
  const canGoForward = week < currentWeekStart;

  return (
    <Card ref={panel} className={styles.panelAccent}>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>
            <span className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" aria-hidden="true" /> Weekly review
            </span>
          </CardTitle>
          <CardDescription className={`${styles.panelDescription} flex flex-wrap items-center gap-x-2 gap-y-1`}>
            <span>
              {shortDate(week)} – {shortDate(weekEndFor(week))}
            </span>
            <span aria-hidden="true">·</span>
            <span>Compared with your own previous week</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <LockKeyhole className="size-3" /> Private
            </span>
          </CardDescription>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous week"
            disabled={!canGoBack}
            onClick={() => setWeek((value) => shiftWeekStart(value, -1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next week"
            disabled={!canGoForward}
            onClick={() => setWeek((value) => shiftWeekStart(value, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {isError ? (
          <p className={styles.warning}>Could not load this weekly review.</p>
        ) : isLoading || !review ? (
          <RowsSkeleton rows={3} />
        ) : (
          <>
            <div>
              <div className="grid gap-3 sm:grid-cols-4">
                <Metric label="Completion" value={formatPercent(review.current.completionRate)} />
                <Metric label="Done" value={String(review.current.completed)} />
                <Metric label="Partial" value={String(review.current.partial)} />
                <Metric label="Not checked in" value={String(review.current.missed)} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                {review.current.scheduled} scheduled opportunities after skips and planned breaks.
                <span
                  className={cn(
                    "ml-2 font-semibold",
                    review.delta === null
                      ? "text-muted-foreground"
                      : review.delta >= 0
                        ? "text-[var(--color-complete)]"
                        : "text-[var(--color-partial)]"
                  )}
                >
                  {deltaLabel(review.delta)}
                </span>
              </p>
            </div>

            <div className="space-y-2">
              <h3 className={styles.subsectionTitle}>By habit</h3>
              {review.habits.length === 0 ? (
                <p className={styles.empty}>
                  No scheduled habits in this week. Nothing to catch up on.
                </p>
              ) : (
                <ul className="space-y-2">
                  {review.habits.map((habit) => (
                    <li
                      key={habit.habitId}
                      className={`${styles.row} grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_7rem]`}
                    >
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: habit.color }}
                        />
                        <span className="truncate">{habit.name}</span>
                      </span>
                      <span className="hidden text-right text-xs tabular sm:block">
                        {deltaLabel(habit.delta)}
                      </span>
                      <span className="text-right text-sm font-semibold tabular">
                        {formatPercent(habit.current.completionRate)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {planFitIds.length > 0 ? (
              <div className={styles.planFitNote}>
                <Sparkles className="size-4" aria-hidden="true" />
                <div>
                  <p>
                    Two quiet weeks in a row. You can make a target smaller, keep it, or change it
                    later — nothing changes automatically.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                    {planFitIds.map((habitId) => {
                      const habit = review.habits.find((item) => item.habitId === habitId);
                      return (
                        <Link
                          key={habitId}
                          href={`/app/habits/${habitId}`}
                          className="text-[0.8125rem] font-semibold text-primary hover:underline"
                        >
                          Adjust {habit?.name ?? "habit"}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="space-y-2 border-t border-border pt-4">
              <h3 className={styles.subsectionTitle}>Context from check-ins</h3>
              {review.contextNotes.length === 0 ? (
                <p className={styles.rowMeta}>No notes attached this week.</p>
              ) : (
                <ul className="space-y-2">
                  {review.contextNotes.map((note) => (
                    <li
                      key={`${note.habitId}-${note.date}`}
                      className={`${styles.previewRow} text-xs`}
                    >
                      <span className="font-medium">
                        {note.habitName ?? "Archived habit"} · {shortDate(note.date)}
                      </span>
                      <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{note.note}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
        <WeeklyReflectionJournal userId={userId} weekStart={week} />
        {review?.note && (
          <details key={week} className="border-t border-border pt-4">
            <summary className={cn(styles.subsectionTitle, "cursor-pointer rounded-sm focus-visible:outline-2")}>
              Previously synced note
            </summary>
            <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-sm">{review.note}</p>
            <p className={styles.panelDescription}>
              This older note is stored in your account and included in your JSON backup. It wasn’t copied into this journal.
            </p>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
