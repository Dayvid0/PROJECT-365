"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { monthLabel, MonthNav } from "@/components/habits/month-nav";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "@/components/tracking/tracking.module.css";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { format } from "date-fns";
import { formatPercent, toMonthString } from "@/domain/calculations";
import { getDailyConquestAreas, getDailyConquestScore } from "@/domain/conquest";
import { DailyConquestPanel } from "@/components/conquest/daily-conquest";
import { apiFetch, errorMessage } from "@/lib/api";
import { useHabits, useLogs, useSnapshot } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

export default function DashboardPage() {
  const userId = useWorkspaceUserId();
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(() => toMonthString(new Date()));
  const [refreshing, setRefreshing] = useState(false);
  const { data: snapshot, isLoading, isError, refetch } = useSnapshot(userId, month);
  const { habits, schedules, exceptions, isLoading: habitsLoading, isError: habitsError } = useHabits(userId);
  const localToday = format(new Date(), "yyyy-MM-dd");
  const isCurrentMonth = toMonthString(new Date()) === month;
  const conquestDate = isCurrentMonth ? localToday : `${month}-01`;
  const { logs, isLoading: logsLoading, isError: logsError } = useLogs(userId, month);
  const showConquest = isCurrentMonth && !habitsLoading && !habitsError && !logsLoading && !logsError;
  const conquest = getDailyConquestScore({
    habits,
    logs,
    schedules,
    exceptions,
    date: conquestDate,
  });

  const refreshSnapshot = async () => {
    setRefreshing(true);
    try {
      await apiFetch(`/api/workspace/snapshots/${encodeURIComponent(month)}`, {
        method: "DELETE",
      });
      await refetch();
      toast.success("Dashboard refreshed");
    } catch (error) {
      toast.error("Could not refresh", { description: errorMessage(error) });
    } finally {
      setRefreshing(false);
      void queryClient.invalidateQueries();
    }
  };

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

  return (
    <div className={cn("space-y-6", styles.page)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>YOUR PRACTICE · OVERVIEW</span>
          <h1 className={styles.title}>Dashboard</h1>
          <p className={styles.subtitle}>{monthLabel(month)} at a glance</p>
        </div>
        <div className={cn("flex items-center gap-2", styles.actions)}>
          <Button variant="outline" size="sm" asChild>
            <Link href="/app/preview">New concept</Link>
          </Button>
          <MonthNav month={month} onChange={setMonth} />
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            aria-label="Refresh snapshot"
            onClick={refreshSnapshot}
            disabled={refreshing}
          >
            <RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} />
          </Button>
        </div>
      </div>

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
      ) : isLoading ? (
        <Card className="animate-pulse">
          <CardContent className="h-64" />
        </Card>
      ) : (
        <>
          {showConquest ? (
            <DailyConquestPanel areas={getDailyConquestAreas(conquest)} nextHabitOrder={habits.length} />
          ) : null}
          <Card className="border-border bg-card">
            <CardContent className="flex flex-col items-center gap-3 py-8">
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
              <p className="text-sm font-medium text-muted-foreground">Monthly completion</p>
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2">
            <Card className={cn("border-[color-mix(in_srgb,#22C55E_50%,var(--border))] bg-card", styles.stat)}>
              <CardHeader className="pb-2">
                <CardDescription className={styles.statLabel}>Best habit</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="truncate text-lg font-bold text-[color:var(--color-complete)]">
                  {snapshot?.bestHabit?.name ?? "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {snapshot?.bestHabit ? formatPercent(snapshot.bestHabit.score) : "No logs yet"}
                </p>
              </CardContent>
            </Card>
            <Card className={cn("border-[color-mix(in_srgb,#F59E0B_50%,var(--border))] bg-card", styles.stat)}>
              <CardHeader className="pb-2">
                <CardDescription className={styles.statLabel}>Focus habit</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="truncate text-lg font-bold text-[color:var(--color-partial)]">
                  {snapshot?.worstHabit?.name ?? "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {snapshot?.worstHabit ? formatPercent(snapshot.worstHabit.score) : "No logs yet"}
                </p>
              </CardContent>
            </Card>
          </div>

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
                      <Bar dataKey="value" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No data for this month yet.{" "}
                  <Link href="/app/grid" className="font-semibold text-primary hover:underline">
                    Fill in the grid
                  </Link>
                  .
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-card py-4 text-center">
            <div>
              <p className="text-lg font-extrabold tabular text-[color:var(--color-complete)]">
                {formatPercent(snapshot?.completionRate ?? 0)}
              </p>
              <p className="text-[11px] text-muted-foreground">Completion</p>
            </div>
            <div>
              <p className="text-lg font-extrabold tabular text-[color:var(--color-missed)]">
                {formatPercent(snapshot?.failureRate ?? 0)}
              </p>
              <p className="text-[11px] text-muted-foreground">Not yet complete</p>
            </div>
            <div>
              <p className="text-lg font-extrabold tabular text-primary">
                {habits.filter((habit) => habit.isActive).length}
              </p>
              <p className="text-[11px] text-muted-foreground">Active habits</p>
            </div>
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
