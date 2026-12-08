"use client";

import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useInsights } from "@/lib/hooks/use-insights";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { ReviewSectionNav } from "@/components/review/review-section-nav";

function fmtCents(cents: number | null): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(cents / 100);
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-md border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold">{value}</p></div>;
}

export default function InsightsPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useInsights(userId);
  const i = data?.insights;

  return (
    <div className={cn("space-y-6", styles.page)}>
      <ReviewSectionNav />
      <div className={styles.pageHead}>
        <span className={styles.eyebrow}>INSIGHTS</span>
        <h1 className={styles.title}>Insights</h1>
        <p className={styles.subtitle}>Independent activity indicators from real records. No aggregate life score.</p>
        {i ? <p className="text-xs text-muted-foreground mt-1">Range: last 30 days ({i.range.from} to {i.range.to})</p> : null}
      </div>

      {isLoading ? <div className="h-48 animate-pulse rounded-lg bg-muted" /> : isError || !i ? <p className="text-sm text-destructive">Could not load insights.</p> : (
        <div className="grid gap-4">
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Productivity</CardTitle>
              <CardDescription>{i.productivity.definition}</CardDescription>
            </CardHeader>
            <CardContent>
              {!i.productivity.hasData ? <p className="text-sm text-muted-foreground">Insufficient data yet. Create/schedule/complete tasks to see trends.</p> : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <Stat label="Completed (30d)" value={i.productivity.completedInRange} />
                  <Stat label="Completed (prev 30d)" value={i.productivity.completedPreviousRange} />
                  <Stat label="Completed today" value={i.productivity.completedToday} />
                  <Stat label="Overdue open" value={i.productivity.overdueOpen} />
                  <Stat label="Scheduled in range" value={i.productivity.scheduledInRange} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Habit consistency</CardTitle>
              <CardDescription>{i.habitConsistency.definition}</CardDescription>
            </CardHeader>
            <CardContent>
              {!i.habitConsistency.hasData ? <p className="text-sm text-muted-foreground">Insufficient data yet. Schedule habits and log check-ins to see consistency.</p> : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Stat label="Completion rate (month snapshot)" value={i.habitConsistency.completionRatePercent == null ? "—" : `${i.habitConsistency.completionRatePercent}%`} />
                  <Stat label="Scheduled opportunities (month)" value={i.habitConsistency.scheduledOpportunities} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Financial management</CardTitle>
              <CardDescription>{i.finance.definition}</CardDescription>
            </CardHeader>
            <CardContent>
              {!i.finance.hasData ? <p className="text-sm text-muted-foreground">Finance summary unavailable.</p> : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Stat label="Current balance" value={fmtCents(i.finance.totalCurrentBalanceCents)} />
                  <Stat label="Upcoming obligations (30d)" value={fmtCents(i.finance.upcomingObligations30dCents)} />
                  <Stat label="Available balance" value={fmtCents(i.finance.availableBalanceCents)} />
                  <Stat label="Upcoming items" value={i.finance.upcomingCount ?? "—"} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Personal development</CardTitle>
              <CardDescription>{i.personalDevelopment.definition}</CardDescription>
            </CardHeader>
            <CardContent>
              {!i.personalDevelopment.hasData ? <p className="text-sm text-muted-foreground">Insufficient data yet. Add goals, journal entries, reading sessions, or focus sessions.</p> : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Stat label="Active goals" value={i.personalDevelopment.activeGoals} />
                  <Stat label="Completed goals" value={i.personalDevelopment.completedGoals} />
                  <Stat label="Milestones done / total" value={`${i.personalDevelopment.milestonesDone} / ${i.personalDevelopment.milestonesTotal}`} />
                  <Stat label="Journal entries (30d)" value={i.personalDevelopment.journalEntriesInRange} />
                  <Stat label="Reading sessions (30d)" value={i.personalDevelopment.readingSessionsInRange} />
                  <Stat label="Focus time (30d, completed)" value={i.personalDevelopment.focusSecondsInRange >= 3600 ? `${Math.floor(i.personalDevelopment.focusSecondsInRange/3600)}h ${Math.floor((i.personalDevelopment.focusSecondsInRange%3600)/60)}m` : `${Math.floor(i.personalDevelopment.focusSecondsInRange/60)}m ${i.personalDevelopment.focusSecondsInRange%60}s`} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
