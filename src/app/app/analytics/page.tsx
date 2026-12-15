"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { eachDayOfInterval, endOfMonth, format, startOfMonth, subDays } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, ShieldCheck } from "lucide-react";
import { MonthlyRhythmWheel } from "@/components/analytics/monthly-rhythm-wheel";
import { WeeklyReviewPanel } from "@/components/analytics/weekly-review-panel";
import { YearInReviewPanel } from "@/components/analytics/year-in-review-panel";
import { ConquestHistory } from "@/components/conquest/conquest-history";
import styles from "@/components/tracking/tracking.module.css";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ChartSkeleton, RowsSkeleton, StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { dailyScore, formatPercent, habitCompletionRate, shiftMonth, toMonthString } from "@/domain/calculations";
import { scheduledDatesForRange } from "@/domain/schedule";
import { useAnalytics, useHabits } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import { ReviewSectionNav } from "@/components/review/review-section-nav";

type ViewMode = "weekly" | "monthly" | "yearly";
const MODES: ViewMode[] = ["weekly", "monthly", "yearly"];

function ChartPanel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-border/70 pt-6 first:border-t-0 first:pt-0">
      <div className="mb-4">
        <h2 className="font-serif text-xl font-medium tracking-tight">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

export default function AnalyticsPage() {
  const userId = useWorkspaceUserId();
  const searchParams = useSearchParams();
  const initialMode = searchParams.get("view");
  const [viewMode, setViewMode] = useState<ViewMode>(
    initialMode === "weekly" || initialMode === "monthly" || initialMode === "yearly"
      ? initialMode
      : "monthly"
  );
  const { data, isLoading, isError } = useAnalytics(userId, 12);
  const { habits } = useHabits(userId);

  const allLogs = data?.logs ?? [];
  const schedules = data?.schedules ?? [];
  const exceptions = data?.exceptions ?? [];
  const activeHabits = habits.filter((habit) => habit.isActive);
  const currentMonth = toMonthString(new Date());
  const rangeStart = data?.months[0] ? `${data.months[0]}-01` : `${currentMonth}-01`;
  const rangeEndMonth = data?.months[data.months.length - 1] ?? currentMonth;
  const rangeEnd = format(
    endOfMonth(new Date(`${rangeEndMonth}-01T00:00:00Z`)),
    "yyyy-MM-dd"
  );

  const rateForHabit = (habitId: string, logs = allLogs) =>
    habitCompletionRate(
      logs.filter((log) => log.habitId === habitId),
      scheduledDatesForRange(schedules, exceptions, rangeStart, rangeEnd, habitId)
    );

  const lineData = (() => {
    if (viewMode === "weekly") {
      const today = new Date();
      return eachDayOfInterval({ start: subDays(today, 6), end: today }).map((day) => {
        const date = format(day, "yyyy-MM-dd");
        const score = dailyScore(allLogs.filter((log) => log.date === date));
        return { label: format(day, "EEE"), value: +(score * 100).toFixed(1) };
      });
    }
    if (viewMode === "monthly") {
      const today = new Date();
      return eachDayOfInterval({ start: startOfMonth(today), end: endOfMonth(today) }).map((day) => {
        const date = format(day, "yyyy-MM-dd");
        const score = dailyScore(allLogs.filter((log) => log.date === date));
        return { label: format(day, "d"), value: +(score * 100).toFixed(1) };
      });
    }
    return Array.from({ length: 12 }, (_, index) => {
      const month = shiftMonth(currentMonth, index - 11);
      const logs = allLogs.filter((log) => log.date.startsWith(`${month}-`));
      const score = dailyScore(logs);
      return { label: format(new Date(`${month}-01T00:00:00`), "MMM"), value: +(score * 100).toFixed(1) };
    });
  })();

  const habitData = activeHabits.slice(0, 8).map((habit) => ({
    label: habit.name.slice(0, 10),
    value: +(rateForHabit(habit.id) * 100).toFixed(1),
  }));

  return (
    <div className={cn("space-y-6", styles.page)}>
      <ReviewSectionNav />
      <PageHeader
        eyebrow="Review"
        title="Analytics"
        description="Trends across scheduled opportunities, not just logged days. Everything here is computed from your own saved check-ins."
        actions={
          <div
            role="group"
            aria-label="Analytics view"
            className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/60 p-1"
          >
            {MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={viewMode === mode}
                onClick={() => setViewMode(mode)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium capitalize transition-colors",
                  viewMode === mode
                    ? "bg-card text-foreground shadow-xs ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {mode}
              </button>
            ))}
          </div>
        }
      />

      {viewMode === "yearly" ? <YearInReviewPanel userId={userId} /> : null}

      <WeeklyReviewPanel userId={userId} />

      <ConquestHistory
        habits={data?.habits ?? habits}
        logs={allLogs}
        schedules={schedules}
        exceptions={exceptions}
        endDate={format(new Date(), "yyyy-MM-dd")}
        days={28}
      />

      {isError ? (
        <Card className="border-destructive/40">
          <CardHeader><CardTitle>Could not load analytics</CardTitle></CardHeader>
        </Card>
      ) : isLoading ? (
        <div role="status" aria-label="Loading analytics" className="space-y-4">
          <StatsTilesSkeleton count={4} />
          <ChartSkeleton className="h-72" />
          <RowsSkeleton rows={4} />
        </div>
      ) : activeHabits.length === 0 || allLogs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <BarChart3 className="size-9 text-muted-foreground" />
            <div>
              <p className="font-serif text-xl">Nothing to chart yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Log a few days in the grid and come back for trends.</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-8">
          <MonthlyRhythmWheel
            months={data?.months ?? []}
            habits={data?.habits ?? activeHabits}
            logs={allLogs}
            schedules={schedules}
            exceptions={exceptions}
          />

          <ChartPanel
            title="Daily scores"
            description="One point per logged habit day; partial counts as half."
          >
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <LineChart data={lineData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  <Tooltip formatter={(value) => `${value}%`} />
                  <Line type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </ChartPanel>

          <ChartPanel
            title="Habit performance"
            description="Completion rate for your top eight habits."
          >
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={habitData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  <Tooltip formatter={(value) => `${value}%`} />
                  <Bar dataKey="value" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartPanel>

          <ChartPanel
            title="Overall stats"
            description="Every bar comes from your own saved check-ins."
          >
            <div className="space-y-3">
              {activeHabits.map((habit) => {
                const rate = rateForHabit(habit.id);
                const color = rate >= 0.7 ? "var(--color-complete)" : rate >= 0.4 ? "var(--color-partial)" : "var(--color-missed)";
                return (
                  <div key={habit.id} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-3">
                    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: habit.color }} />
                      <span className="truncate">{habit.name}</span>
                    </span>
                    <div className={styles.barTrack}>
                      <div className={styles.barFill} style={{ width: `${rate * 100}%`, backgroundColor: color }} />
                    </div>
                    <span className="text-right text-sm font-semibold tabular-nums">{formatPercent(rate)}</span>
                  </div>
                );
              })}
            </div>
          </ChartPanel>

          {viewMode !== "yearly" ? <YearInReviewPanel userId={userId} /> : null}

          <p className={styles.privacyNote}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span>
              <strong>Private by default.</strong> These charts describe only your own history.
              No participant names, rankings, or progress feeds are shown here.
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
