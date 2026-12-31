"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Award, Flame, Gift, RefreshCw, Sparkles, Trophy } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { RowsSkeleton, StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import type {
  AchievementHabitSummary,
  AchievementRecord,
  AchievementsResponse,
} from "@/domain/achievements";
import type {
  ResolveTransactionKind,
  ResolveWalletActivityItem,
  ResolveWalletTotals,
} from "@/domain/resolve";
import { useAchievements } from "@/lib/hooks/use-achievements";
import { DEFAULT_RESOLVE_WALLET_PAGE_SIZE, useResolveWallet } from "@/lib/hooks/use-resolve-wallet";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

const ACTIVITY_TYPE_LABELS: Record<ResolveTransactionKind, string> = {
  earn: "Earned",
  reversal: "Reversed",
  adjustment: "Adjustment",
  spend: "Spent",
  refund: "Refund",
};

function formatHabitDate(dateKey: string | null): string | null {
  if (!dateKey) return null;
  const parsed = new Date(`${dateKey.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

function formatTransactionDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
}

export default function RewardsPage() {
  const userId = useWorkspaceUserId();
  // Remount per account so paged activity and query keys never leak across users.
  return <RewardsContent key={userId} userId={userId} />;
}

function RewardsContent({ userId }: { userId: string }) {
  const [offset, setOffset] = useState(0);
  const [pages, setPages] = useState<Record<number, ResolveWalletActivityItem[]>>({});
  const [lastSummary, setLastSummary] = useState<ResolveWalletTotals | null>(null);
  const [lastHasMore, setLastHasMore] = useState(false);
  const query = useResolveWallet(userId, {
    limit: DEFAULT_RESOLVE_WALLET_PAGE_SIZE,
    offset,
  });

  useEffect(() => {
    if (!query.data) return;
    setPages((current) => ({ ...current, [offset]: query.data.activity }));
    setLastSummary(query.data.summary);
    setLastHasMore(query.data.hasMore);
  }, [query.data, offset]);

  const activity = useMemo(() => {
    const mergedPages: Record<number, ResolveWalletActivityItem[]> = query.data
      ? { ...pages, [offset]: query.data.activity }
      : pages;
    const seen = new Set<string>();
    const items: ResolveWalletActivityItem[] = [];
    for (const pageOffset of Object.keys(mergedPages)
      .map(Number)
      .sort((a, b) => a - b)) {
      for (const item of mergedPages[pageOffset] ?? []) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
    }
    return items;
  }, [pages, query.data, offset]);

  const summary = query.data?.summary ?? lastSummary;
  const hasMore = query.data?.hasMore ?? lastHasMore;
  const initialLoading = query.isLoading && !summary;
  const initialError = query.isError && !summary;

  return (
    <div className={cn("space-y-6", styles.page)}>
      <GrowSectionNav />
      <PageHeader
        eyebrow="Grow"
        title="Rewards"
        description="RESOLVE rewards collected from qualifying habit days. Spending and exclusive rewards are not available yet."
        actions={
          <Button asChild variant="outline">
            <Link href="/app/rewards/vault">Explore the ETHOS Vault</Link>
          </Button>
        }
      />

      {initialLoading ? (
        <div role="status" aria-label="Loading rewards" className="space-y-4">
          <StatsTilesSkeleton count={3} />
          <RowsSkeleton rows={4} />
        </div>
      ) : initialError ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-5">
            <p role="alert" className="text-sm text-destructive">
              Could not load rewards.
            </p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              <RefreshCw className="size-4" /> Retry
            </Button>
          </CardContent>
        </Card>
      ) : summary ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-[#F2C744]" aria-hidden="true" />
                  Available RESOLVE
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="rounded-xl bg-[#1C1B18] px-4 py-3 font-serif text-4xl font-semibold text-[#F2C744] tabular-nums">
                  {summary.availableBalance}
                </p>
                <p className="text-sm text-muted-foreground">
                  Spending RESOLVE is not available yet.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Lifetime progress</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-muted-foreground">Net earned</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold tabular-nums">
                      {summary.lifetimeEarned}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Reversed</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold tabular-nums">
                      {summary.lifetimeReversed}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Spent</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold tabular-nums">
                      {summary.lifetimeSpent}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Gift className="size-4 text-[#F2C744]" aria-hidden="true" />
                  System status
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <Badge variant="secondary">Collecting RESOLVE</Badge>
                <p className="text-sm text-muted-foreground">
                  Exclusive rewards will be available later. Redemption is not part of this phase.
                </p>
              </CardContent>
            </Card>
          </div>

          <section className="space-y-3" aria-label="Recent RESOLVE activity">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-xl font-medium">Recent activity</h2>
              {activity.length > 0 ? (
                <span className="text-sm text-muted-foreground tabular-nums">
                  {activity.length} {activity.length === 1 ? "entry" : "entries"}
                </span>
              ) : null}
            </div>

            {query.isError ? (
              <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
                Could not load more activity.
                <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                  Retry
                </Button>
              </p>
            ) : null}

            {activity.length === 0 ? (
              <EmptyState
                icon={<Gift className="size-6 text-[#F2C744]" aria-hidden="true" />}
                title="No RESOLVE activity yet"
                description="Complete a habit from an eligible source to start collecting RESOLVE."
              />
            ) : (
              <>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {activity.map((item) => {
                    const habitDate = formatHabitDate(item.habitDate);
                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">
                              {ACTIVITY_TYPE_LABELS[item.type] ?? item.type}
                            </Badge>
                            <span className="font-medium">
                              {item.habitName ?? "RESOLVE activity"}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground">{item.explanation}</p>
                          <p className="text-xs text-muted-foreground">
                            {habitDate ? `Habit date ${habitDate} · ` : ""}
                            {formatTransactionDate(item.transactionDate)}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 font-serif text-lg font-semibold tabular-nums",
                            item.amount >= 0 ? "text-[#1F7A3E]" : "text-destructive"
                          )}
                        >
                          {item.amount > 0 ? "+" : ""}
                          {item.amount}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {hasMore ? (
                  <div className="flex justify-center">
                    <Button
                      variant="outline"
                      disabled={query.isFetching}
                      onClick={() =>
                        setOffset((current) => current + DEFAULT_RESOLVE_WALLET_PAGE_SIZE)
                      }
                    >
                      {query.isFetching ? "Loading…" : "Load more"}
                    </Button>
                  </div>
                ) : (
                  <p className="text-center text-sm text-muted-foreground">No more history.</p>
                )}
              </>
            )}
          </section>
        </>
      ) : null}

      <AchievementsSections userId={userId} />
    </div>
  );
}

function formatEarnedDate(dateKey: string): string {
  const parsed = new Date(`${dateKey.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

/**
 * Habit streaks and the five permanent milestones. Achievements never award
 * RESOLVE, so these sections are independent of the wallet query.
 */
function AchievementsSections({ userId }: { userId: string }) {
  const query = useAchievements(userId);
  const data = query.data;

  if (query.isLoading && !data) {
    return (
      <div role="status" aria-label="Loading achievements" className="space-y-4">
        <RowsSkeleton rows={3} />
        <RowsSkeleton rows={3} />
      </div>
    );
  }

  if (query.isError && !data) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-5">
          <p role="alert" className="text-sm text-destructive">
            Could not load streaks and achievements.
          </p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            <RefreshCw className="size-4" /> Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  // Tolerate a partial payload: an older server or a mocked response must never
  // break the wallet sections rendered above.
  return (
    <>
      <HabitStreaksSection habits={data.habits ?? []} />
      <AchievementsSection
        definitions={data.definitions ?? []}
        achievements={data.achievements ?? []}
      />
    </>
  );
}

function HabitStreaksSection({ habits }: { habits: AchievementHabitSummary[] }) {
  return (
    <section className="space-y-3" aria-label="Habit streaks">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-serif text-xl font-medium">
          <Flame className="size-4 text-[#F2C744]" aria-hidden="true" />
          Habit streaks
        </h2>
        {habits.length > 0 ? (
          <span className="text-sm text-muted-foreground tabular-nums">
            {habits.length} {habits.length === 1 ? "habit" : "habits"}
          </span>
        ) : null}
      </div>

      {habits.length === 0 ? (
        <EmptyState
          icon={<Flame className="size-6 text-[#F2C744]" aria-hidden="true" />}
          title="No streaks yet"
          description="Add an active habit and complete a scheduled day to start a streak."
        />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {habits.map((habit) => (
            <li key={habit.habitId} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{habit.habitName}</span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {habit.currentStreak} day streak · best {habit.personalBest}
                </span>
              </div>
              <dl className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Current streak</dt>
                  <dd className="mt-1 font-serif text-xl font-semibold tabular-nums">
                    {habit.currentStreak}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Personal best</dt>
                  <dd className="mt-1 font-serif text-xl font-semibold tabular-nums">
                    {habit.personalBest}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Total sessions</dt>
                  <dd className="mt-1 font-serif text-xl font-semibold tabular-nums">
                    {habit.totalSessions}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-muted-foreground">
                {habit.nextMilestone && habit.progress
                  ? `Next milestone: ${habit.nextMilestone.name} — ${habit.progress.current} / ${habit.progress.target} sessions`
                  : "Every milestone earned for this habit."}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AchievementsSection({
  definitions,
  achievements,
}: Pick<AchievementsResponse, "definitions" | "achievements">) {
  const byCode = new Map<string, AchievementRecord[]>();
  for (const record of achievements) {
    byCode.set(record.achievementCode, [
      ...(byCode.get(record.achievementCode) ?? []),
      record,
    ]);
  }
  const ordered = [...definitions].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <section className="space-y-3" aria-label="Achievements">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-serif text-xl font-medium">
          <Trophy className="size-4 text-[#F2C744]" aria-hidden="true" />
          Achievements
        </h2>
        <span className="text-sm text-muted-foreground tabular-nums">
          {achievements.length} {achievements.length === 1 ? "milestone" : "milestones"} earned
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        Milestones are permanent and count fully completed scheduled habit days. They do not award
        RESOLVE.
      </p>

      <ul className="grid gap-3 sm:grid-cols-2">
        {ordered.map((definition) => {
          const earned = byCode.get(definition.code) ?? [];
          const unlocked = earned.length > 0;
          return (
            <li key={definition.code}>
              <Card className={cn(!unlocked && "opacity-70")}>
                <CardContent className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium">
                      {unlocked ? (
                        <Trophy className="size-4 text-[#F2C744]" aria-hidden="true" />
                      ) : (
                        <Award className="size-4 text-muted-foreground" aria-hidden="true" />
                      )}
                      {definition.name}
                    </span>
                    <Badge variant={unlocked ? "secondary" : "outline"}>
                      {unlocked ? "Unlocked" : `Locked · ${definition.threshold} sessions`}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">{definition.description}</p>
                  {unlocked ? (
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {earned.map((record) => (
                        <li key={record.id} className="tabular-nums">
                          {record.habitNameSnapshot} · {formatEarnedDate(record.earnedDate)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Complete {definition.threshold} scheduled habit days to unlock.
                    </p>
                  )}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
