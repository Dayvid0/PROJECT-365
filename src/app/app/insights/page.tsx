"use client";

import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useInsights } from "@/lib/hooks/use-insights";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { ReviewSectionNav } from "@/components/review/review-section-nav";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";

function fmtCents(cents: number | null): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(cents / 100);
}

export default function InsightsPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useInsights(userId);
  const i = data?.insights;

  return (
    <div className={cn("space-y-6", styles.page)}>
      <ReviewSectionNav />
      <PageHeader
        eyebrow="INSIGHTS"
        title="Insights"
        description="Independent activity indicators from real records. No aggregate life score."
        meta={i ? <p className="text-xs text-muted-foreground mt-1">Range: last 30 days ({i.range.from} to {i.range.to})</p> : null}
      />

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
                  <StatCard label="Completed (30d)" value={i.productivity.completedInRange} />
                  <StatCard label="Completed (prev 30d)" value={i.productivity.completedPreviousRange} />
                  <StatCard label="Completed today" value={i.productivity.completedToday} />
                  <StatCard label="Overdue open" value={i.productivity.overdueOpen} />
                  <StatCard label="Scheduled in range" value={i.productivity.scheduledInRange} />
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
                  <StatCard label="Completion rate (month snapshot)" value={i.habitConsistency.completionRatePercent == null ? "—" : `${i.habitConsistency.completionRatePercent}%`} />
                  <StatCard label="Scheduled opportunities (month)" value={i.habitConsistency.scheduledOpportunities} />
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
                  <StatCard label="Current balance" value={fmtCents(i.finance.totalCurrentBalanceCents)} />
                  <StatCard label="Upcoming obligations (30d)" value={fmtCents(i.finance.upcomingObligations30dCents)} />
                  <StatCard label="Available balance" value={fmtCents(i.finance.availableBalanceCents)} />
                  <StatCard label="Upcoming items" value={i.finance.upcomingCount ?? "—"} />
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
                  <StatCard label="Active goals" value={i.personalDevelopment.activeGoals} />
                  <StatCard label="Completed goals" value={i.personalDevelopment.completedGoals} />
                  <StatCard label="Milestones done / total" value={`${i.personalDevelopment.milestonesDone} / ${i.personalDevelopment.milestonesTotal}`} />
                  <StatCard label="Journal entries (30d)" value={i.personalDevelopment.journalEntriesInRange} />
                  <StatCard label="Reading sessions (30d)" value={i.personalDevelopment.readingSessionsInRange} />
                  <StatCard label="Focus time (30d, completed)" value={i.personalDevelopment.focusSecondsInRange >= 3600 ? `${Math.floor(i.personalDevelopment.focusSecondsInRange/3600)}h ${Math.floor((i.personalDevelopment.focusSecondsInRange%3600)/60)}m` : `${Math.floor(i.personalDevelopment.focusSecondsInRange/60)}m ${i.personalDevelopment.focusSecondsInRange%60}s`} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
