"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import Image from "next/image";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MonthNav, monthLabel } from "@/components/habits/month-nav";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "./dashboard-new-concept.module.css";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { daysInMonth, formatDateKey, scheduledOpportunitiesForRange } from "@/domain/schedule";
import { formatPercent, toMonthString } from "@/domain/calculations";
import { apiFetch } from "@/lib/api";
import { useHabits, useLogs, useSnapshot } from "@/lib/hooks/use-workspace";
import { pickImageForCategory, type ImageCategory } from "@/lib/image-library";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import type { Habit, HabitLog } from "@/domain/types";

const FOCUS_CARDS: Array<{ category: ImageCategory; title: string; caption: string; slot: string }> = [
  { category: "strength", title: "Strength", caption: "Build capacity gently.", slot: "focus-strength" },
  { category: "movement", title: "Movement", caption: "Show up for your body.", slot: "focus-movement" },
  { category: "nutrition", title: "Nourish", caption: "Eat like care matters.", slot: "focus-nutrition" },
  { category: "reading", title: "Reading", caption: "Keep a little attention.", slot: "focus-reading" },
  { category: "reflection", title: "Reflection", caption: "Make room to look inward.", slot: "focus-reflection" },
  { category: "recovery", title: "Recovery", caption: "Rest is part of the work.", slot: "focus-recovery" },
];

interface HabitHighlight {
  habit: Habit;
  scheduled: number;
  completed: number;
  dueNotComplete: number;
  upcoming: number;
  rate: number;
}

export default function DashboardNewConcept() {
  const userId = useWorkspaceUserId();
  const [month, setMonth] = useState(() => toMonthString(new Date()));
  const [refreshing, setRefreshing] = useState(false);
  const { data: snapshot, isLoading, isError, refetch } = useSnapshot(userId, month);
  const { habits, schedules, exceptions, isLoading: habitsLoading } =
    useHabits(userId);
  const { logs, isLoading: logsLoading } = useLogs(userId, month);

  const refreshSnapshot = async () => {
    setRefreshing(true);
    try {
      await apiFetch(`/api/workspace/snapshots/${encodeURIComponent(month)}`, {
        method: "DELETE",
      });
      await refetch();
    } catch {
      // Preview keeps its own quiet failure state; the current dashboard toasts.
    } finally {
      setRefreshing(false);
      // Intentionally no query invalidation here: the preview stays read-only.
    }
  };

  const monthDate = useMemo(() => {
    const [year, monthNumber] = month.split("-").map(Number);
    return { year: year ?? 1970, month: monthNumber ?? 1 };
  }, [month]);
  const monthStart = `${month}-01`;
  const monthEnd = formatDateKey(monthDate.year, monthDate.month, daysInMonth(monthDate.year, monthDate.month));
  const todayKey = format(new Date(), "yyyy-MM-dd");

  const highlights = useMemo<HabitHighlight[]>(() => {
    if (!schedules.length) return [];
    const activeHabits = habits.filter((habit) => habit.isActive);
    const result: HabitHighlight[] = [];
    for (const habit of activeHabits) {
      const opportunities = scheduledOpportunitiesForRange(
        schedules,
        exceptions,
        monthStart,
        monthEnd,
        habit.id
      );
      const scheduledDates = [...new Set(opportunities.map((opportunity) => opportunity.date))];
      const byDate = new Map<string, HabitLog>();
      for (const log of logs.filter(
        (entry) => entry.habitId === habit.id && entry.date.startsWith(month)
      )) {
        const existing = byDate.get(log.date);
        if (!existing || (log.status ?? 0) > (existing.status ?? 0)) byDate.set(log.date, log);
      }
      let completed = 0;
      let dueNotComplete = 0;
      let upcoming = 0;
      for (const date of scheduledDates) {
        const status = byDate.get(date)?.status ?? 0;
        // Each scheduled occurrence lands in exactly one bucket, so the three
        // summary numbers always add up to the scheduled total.
        if (status >= 1) completed += 1;
        else if (date > todayKey) upcoming += 1;
        else dueNotComplete += 1;
      }
      result.push({
        habit,
        scheduled: scheduledDates.length,
        completed,
        dueNotComplete,
        upcoming,
        rate: scheduledDates.length ? completed / scheduledDates.length : 0,
      });
    }
    return result;
  }, [habits, schedules, exceptions, logs, monthStart, monthEnd, todayKey, month]);

  const totals = useMemo(() => {
    const scheduled = highlights.reduce((sum, item) => sum + item.scheduled, 0);
    const completed = highlights.reduce((sum, item) => sum + item.completed, 0);
    const dueNotComplete = highlights.reduce((sum, item) => sum + item.dueNotComplete, 0);
    const upcoming = highlights.reduce((sum, item) => sum + item.upcoming, 0);
    return { scheduled, completed, dueNotComplete, upcoming };
  }, [highlights]);

  const weekly = snapshot
    ? [
        { label: "W1", value: +(snapshot.weeklyAverages.week1 * 100).toFixed(1) },
        { label: "W2", value: +(snapshot.weeklyAverages.week2 * 100).toFixed(1) },
        { label: "W3", value: +(snapshot.weeklyAverages.week3 * 100).toFixed(1) },
        { label: "W4", value: +(snapshot.weeklyAverages.week4 * 100).toFixed(1) },
      ]
    : [];
  const rate = snapshot?.completionRate ?? 0;
  const circumference = 2 * Math.PI * 66;

  const topHighlights = [...highlights].sort((a, b) => b.completed - a.completed).slice(0, 4);

  const loadState = habitsLoading || logsLoading || (!habits.length && !snapshot);
  const localDayKey = format(new Date(), "yyyy-MM-dd");
  const focusImages = FOCUS_CARDS.map((card) => ({
    ...card,
    image: pickImageForCategory(card.category, { dateKey: localDayKey, slot: card.slot }),
  }));

  return (
    <div className={cn(styles.page, "space-y-6")}>
      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}>Your practice · overview</span>
          <h1 className={styles.title}>{monthLabel(month)}</h1>
          <p className={styles.subtitle}>A calm read of the month you are building.</p>
        </div>
        <div className={cn("flex items-center gap-2", styles.actions)}>
          <MonthNav month={month} onChange={setMonth} />
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            aria-label="Refresh snapshot"
            onClick={() => void refreshSnapshot()}
            disabled={refreshing}
          >
            <RefreshCw className={cn("size-4", refreshing && "animate-spin motion-reduce:animate-none")} />
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/app/reading">Reading hub</Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/app">Current dashboard</Link>
          </Button>
        </div>
      </div>

      <span className={styles.previewBadge}>
        <Sparkles className="size-3" aria-hidden="true" />
        Preview concept
      </span>

      {isError ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle>Could not load this month</CardTitle>
            <CardDescription>Check your connection and try again.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => void refetch()}>Retry</Button>
          </CardContent>
        </Card>
      ) : isLoading || loadState ? (
        <Card role="status" aria-label="Loading dashboard">
          <CardContent className="pt-6"><Skeleton aria-hidden="true" className="h-64 w-full rounded-xl" /></CardContent>
        </Card>
      ) : (
        <>
          <div className={styles.gridTwo}>
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Monthly completion</CardTitle>
                <CardDescription>Only days that were actually scheduled are counted.</CardDescription>
              </CardHeader>
              <CardContent>
                <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
                <div className={styles.ringRow}>
                  <svg viewBox="0 0 160 160" className="size-40" role="img" aria-label={`${formatPercent(rate)} monthly completion`}>
                    <circle cx="80" cy="80" r="66" fill="none" stroke="var(--border)" strokeWidth="12" />
                    <circle
                      cx="80"
                      cy="80"
                      r="66"
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={`${rate * circumference} ${circumference}`}
                      transform="rotate(-90 80 80)"
                    />
                    <text x="80" y="78" textAnchor="middle" className="fill-foreground text-3xl font-extrabold tabular">
                      {(rate * 100).toFixed(1)}
                    </text>
                    <text x="80" y="98" textAnchor="middle" className="fill-muted-foreground text-xs font-semibold">
                      % complete
                    </text>
                  </svg>
                  <p className={styles.ringCaption}>Monthly completion</p>
                </div>
                <div className={styles.statusList}>
                  <div className={styles.statusRow}>
                    <div>
                      <p className={styles.statusLabel}>Scheduled check-ins</p>
                      <p className={styles.statusHint}>Due opportunities in this month.</p>
                    </div>
                    <p className={styles.statusValue}>{totals.scheduled}</p>
                  </div>
                  <div className={styles.statusRow}>
                    <div>
                      <p className={styles.statusLabel}>Completed</p>
                      <p className={styles.statusHint}>Saved with a completed status.</p>
                    </div>
                    <p className={styles.statusValue}>{totals.completed}</p>
                  </div>
                  <div className={styles.statusRow}>
                    <div>
                      <p className={styles.statusLabel}>Due but not complete</p>
                      <p className={styles.statusHint}>Missed or partial — not scored as failures yet.</p>
                    </div>
                    <p className={styles.statusValue}>{totals.dueNotComplete}</p>
                  </div>
                  <div className={styles.statusRow}>
                    <div>
                      <p className={styles.statusLabel}>Upcoming</p>
                      <p className={styles.statusHint}>Scheduled after today.</p>
                    </div>
                    <p className={styles.statusValue}>{totals.upcoming}</p>
                  </div>
                </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Weekly averages</CardTitle>
                <CardDescription>Based on days you actually logged.</CardDescription>
              </CardHeader>
              <CardContent>
                {weekly.some((item) => item.value > 0) ? (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart data={weekly} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="4 4" stroke="var(--border)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                        <Tooltip formatter={(value) => `${value}%`} />
                        <Bar dataKey="value" fill="var(--primary)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    No data for this month yet.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className={styles.gridTwo}>
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Habit highlights</CardTitle>
                <CardDescription>Best completed rhythms from this month.</CardDescription>
              </CardHeader>
              <CardContent className={styles.highlights}>
                {topHighlights.length === 0 ? (
                  <div className={styles.empty}>No habits logged for this month yet.</div>
                ) : (
                  topHighlights.map((item) => (
                    <div className={styles.highlightRow} key={item.habit.id}>
                      <span className={styles.rowDot} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className={styles.rowName}>{item.habit.name}</p>
                        <p className={styles.rowMeta}>
                          {item.completed} of {item.scheduled} completed · {formatPercent(item.rate)}
                        </p>
                      </div>
                      <div className={styles.barTrack} aria-hidden="true">
                        <div
                          className={styles.barFill}
                          style={{ width: `${Math.round(item.rate * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
                {snapshot?.bestHabit ? (
                  <p className={styles.rowMeta}>
                    Best habit this month: <strong>{snapshot.bestHabit.name}</strong> (
                    {formatPercent(snapshot.bestHabit.score)}).
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>This month&apos;s focus</CardTitle>
                <CardDescription>Small, repeatable intentions — not another scoreboard.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className={styles.focusGrid}>
                  {focusImages.map((item) => (
                    <figure className={styles.focusCard} key={item.slot} style={{ margin: 0 }}>
                      <div className={styles.focusMedia}>
                        <Image
                          src={item.image.src}
                          alt={item.image.alt}
                          fill
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="object-cover"
                          style={{ objectPosition: item.image.focalPoint === "top" ? "center top" : item.image.focalPoint === "bottom" ? "center bottom" : "center center" }}
                        />
                      </div>
                      <figcaption className={styles.focusFigcaption}>
                        <p className={styles.focusTitle}>{item.title}</p>
                        <p className={styles.focusCaption}>{item.caption}</p>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <p className={styles.privacyNote}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span>
              <strong>Private by default.</strong> These numbers come only from your own saved
              check-ins. Nothing here is public unless you choose to share through an invite-only
              Circle.
            </span>
          </p>
        </>
      )}
    </div>
  );
}
