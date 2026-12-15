"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartSkeleton, StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import { StatCard } from "@/components/ui/stat-card";
import { useYearReview } from "@/lib/hooks/use-insights";

function fmtFocus(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function YearInReviewPanel({ userId }: { userId: string }) {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, isError } = useYearReview(userId, year);
  const r = data?.review;

  async function downloadCard() {
    setDownloading(true);
    try {
      const response = await fetch(`/api/share/year-card?year=${encodeURIComponent(String(year))}`, {
        headers: { "X-Daymark-Workspace": userId },
      });
      if (!response.ok) {
        throw new Error(`Could not render card (${response.status}).`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `ethos-year-${year}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`Saved ETHOS ${year} summary card.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not download year card.");
    } finally {
      setDownloading(false);
    }
  }

  const chartData = (r?.habits.monthly ?? []).map((m) => ({
    label: m.label,
    rate: m.completionRate ?? 0,
    conquered: m.conqueredDays,
    scheduled: m.scheduled,
  }));

  return (
    <section
      id="year-in-review"
      aria-labelledby="year-in-review-heading"
      className="space-y-5 border-t border-border/70 pt-6 first:border-t-0 first:pt-0"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="year-in-review-heading" className="font-serif text-xl font-medium tracking-tight">
            Year in Review · {year}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Full-year totals across habits, conquered days, focus, reading, tasks, and private journal count
            {r ? ` (${r.range.from} to ${r.range.to})` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-border bg-card p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 rounded-full p-0"
              aria-label="Previous year"
              onClick={() => setYear((y) => Math.max(2020, y - 1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="px-2.5 text-xs font-semibold tabular">{year}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 rounded-full p-0"
              aria-label="Next year"
              disabled={year >= currentYear}
              onClick={() => setYear((y) => Math.min(currentYear, y + 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full gap-1.5"
            disabled={downloading || isLoading || !r}
            onClick={() => void downloadCard()}
          >
            {downloading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                Preparing image…
              </>
            ) : (
              <>
                <Download className="size-3.5" aria-hidden="true" />
                Download card
              </>
            )}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div role="status" aria-label="Loading year in review" className="space-y-4">
          <StatsTilesSkeleton count={6} />
          <ChartSkeleton />
        </div>
      ) : isError || !r ? (
        <Card className="border-border bg-card">
          <CardContent className="py-6 text-sm text-destructive">
            Could not load Year in Review for {year}.
          </CardContent>
        </Card>
      ) : !r.hasData ? (
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle>No recorded activity in {year}</CardTitle>
            <CardDescription>
              Check in on habits, log focus blocks, read, or write journal entries and your {year} summary will build here automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button asChild className="rounded-full">
              <Link href="/app/today">Check in today</Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/app/grid">Open habit grid</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard
              label="Habit completion"
              value={r.habits.overallRate !== null ? `${r.habits.overallRate}%` : "–"}
              detail={`${r.habits.completedCheckIns} / ${r.habits.scheduledOpportunities}`}
            />
            <StatCard
              label="Days conquered"
              value={r.habits.conqueredDays}
              detail={`Best streak ${r.habits.bestConquestStreak}d`}
            />
            <StatCard
              label="Focus time"
              value={fmtFocus(r.focus.totalSeconds)}
              detail={`${r.focus.sessionsCount} sessions`}
            />
            <StatCard
              label="Pages read"
              value={r.reading.pagesRead}
              detail={`${r.reading.booksFinished} finished`}
            />
            <StatCard
              label="Tasks done"
              value={r.tasks.completedCount}
              detail={`${r.goals.completedCount} goals won`}
            />
            <StatCard
              label="Journal entries"
              value={r.journal.entriesCount}
              detail="Private count only"
            />
          </div>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle>Monthly consistency</CardTitle>
              <CardDescription>
                {r.habits.bestMonth
                  ? `Strongest month: ${r.habits.bestMonth.label} (${r.habits.bestMonth.completionRate}% · ${r.habits.bestMonth.conqueredDays} conquered days)`
                  : "Schedule-aware habit completion rate for each month."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      formatter={(value) => [`${value}%`, "Completion"]}
                      contentStyle={{
                        backgroundColor: "var(--card)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="rate" fill="#1f9d55" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Most consistent habits</CardTitle>
                <CardDescription>Ranked by completion rate over scheduled opportunities in {year}.</CardDescription>
              </CardHeader>
              <CardContent>
                {r.habits.topHabits.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No completed habit check-ins recorded yet.</p>
                ) : (
                  <div className="space-y-3">
                    {r.habits.topHabits.map((h) => (
                      <div key={h.habitId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="flex items-center gap-2 font-medium">
                            <span
                              className="inline-block size-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: h.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{h.name}</span>
                          </span>
                          <span className="shrink-0 text-xs font-semibold tabular">
                            {h.completionRate}% · {h.completed}/{h.scheduled}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${h.completionRate}%`, backgroundColor: h.color }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Highlights &amp; totals</CardTitle>
                <CardDescription>Everything stays private unless you download and share the summary card.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center justify-between border-b border-border/60 pb-2">
                  <span className="text-muted-foreground">Best habit</span>
                  <span className="font-medium">
                    {r.habits.bestHabit
                      ? `${r.habits.bestHabit.name} (${r.habits.bestHabit.completionRate}%)`
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-border/60 pb-2">
                  <span className="text-muted-foreground">Reading time</span>
                  <span className="font-medium tabular">
                    {r.reading.minutesRead} min · {r.reading.sessionsCount} sessions
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-border/60 pb-2">
                  <span className="text-muted-foreground">Active goals</span>
                  <span className="font-medium tabular">{r.goals.activeCount}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Active habits</span>
                  <span className="font-medium tabular">{r.habits.activeHabitsCount}</span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}
