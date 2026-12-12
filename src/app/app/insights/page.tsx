"use client";

import type { ReactNode } from "react";
import { FinanceAccountsLink, FinanceSummaryContent } from "@/components/finance/finance-summary";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useInsights } from "@/lib/hooks/use-insights";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { ReviewSectionNav } from "@/components/review/review-section-nav";
import { PageHeader } from "@/components/ui/page-header";
import { ChartSkeleton, StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import { StatCard } from "@/components/ui/stat-card";

function fmtFocus(seconds: number): string {
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function InsightSection({
  title,
  definition,
  hasData,
  empty,
  children,
}: {
  title: string;
  definition: string;
  hasData: boolean;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-border/70 pt-6 first:border-t-0 first:pt-0">
      <div className="mb-5">
        <h2 className="font-serif text-xl font-medium tracking-tight">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{definition}</p>
      </div>
      {hasData ? children : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
}

export default function InsightsPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useInsights(userId);
  const i = data?.insights;

  return (
    <div className={cn("space-y-6", styles.page)}>
      <ReviewSectionNav />
      <PageHeader
        eyebrow="Review"
        title="Insights"
        description="Independent activity indicators from real records. No aggregate life score."
        meta={i ? <p className="text-xs text-muted-foreground">Last 30 days · {i.range.from} to {i.range.to}</p> : null}
      />

      {isLoading ? (
        <div role="status" aria-label="Loading insights" className="space-y-4">
          <StatsTilesSkeleton count={4} />
          <ChartSkeleton />
        </div>
      ) : isError || !i ? (
        <div className="space-y-2">
          <p className="text-sm text-destructive">Could not load insights.</p>
          <FinanceAccountsLink />
        </div>
      ) : (
        <div className="space-y-8">
          <InsightSection
            title="Productivity"
            definition={i.productivity.definition}
            hasData={i.productivity.hasData}
            empty="Insufficient data yet. Create, schedule, and complete tasks to see trends."
          >
            <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
              <StatCard label="Completed · 30d" value={i.productivity.completedInRange} />
              <StatCard label="Previous 30d" value={i.productivity.completedPreviousRange} />
              <StatCard label="Completed today" value={i.productivity.completedToday} />
              <StatCard label="Overdue open" value={i.productivity.overdueOpen} />
              <StatCard label="Scheduled · 30d" value={i.productivity.scheduledInRange} />
            </div>
          </InsightSection>

          <InsightSection
            title="Habit consistency"
            definition={i.habitConsistency.definition}
            hasData={i.habitConsistency.hasData}
            empty="Insufficient data yet. Schedule habits and log check-ins to see consistency."
          >
            <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:max-w-md">
              <StatCard
                label="Completion rate"
                value={i.habitConsistency.completionRatePercent == null ? "—" : `${i.habitConsistency.completionRatePercent}%`}
                detail="Month snapshot"
              />
              <StatCard
                label="Opportunities"
                value={i.habitConsistency.scheduledOpportunities}
                detail="Scheduled this month"
              />
            </div>
          </InsightSection>

          <section aria-labelledby="insights-finance-heading" className="space-y-4 border-t border-border/70 pt-6">
            <div>
              <h2 id="insights-finance-heading" className="font-serif text-xl font-medium tracking-tight">Financial management</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Current recorded balances, not limited to the activity period above.</p>
            </div>
            <FinanceSummaryContent summary={i.finance} />
          </section>

          <InsightSection
            title="Personal development"
            definition={i.personalDevelopment.definition}
            hasData={i.personalDevelopment.hasData}
            empty="Insufficient data yet. Add goals, journal entries, reading sessions, or focus sessions."
          >
            <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">
              <StatCard label="Active goals" value={i.personalDevelopment.activeGoals} />
              <StatCard label="Completed goals" value={i.personalDevelopment.completedGoals} />
              <StatCard
                label="Milestones"
                value={`${i.personalDevelopment.milestonesDone} / ${i.personalDevelopment.milestonesTotal}`}
                detail="Done / total"
              />
              <StatCard label="Journal · 30d" value={i.personalDevelopment.journalEntriesInRange} />
              <StatCard label="Reading · 30d" value={i.personalDevelopment.readingSessionsInRange} />
              <StatCard
                label="Focus · 30d"
                value={fmtFocus(i.personalDevelopment.focusSecondsInRange)}
                detail="Completed sessions"
              />
            </div>
          </InsightSection>
        </div>
      )}
    </div>
  );
}
