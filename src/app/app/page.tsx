"use client";

import Link from "next/link";
import { CalendarDays, CheckCircle2, Circle, ListTodo, TrendingUp } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useOverview } from "@/lib/hooks/use-overview";
import { useUpdateTask } from "@/lib/hooks/use-tasks";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

function localDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function unavailable(value: unknown): value is { unavailable: true } {
  return Boolean(value && typeof value === "object" && "unavailable" in (value as Record<string, unknown>));
}

export default function OverviewPage() {
  const userId = useWorkspaceUserId();
  const today = localDateKey();
  const { data, isLoading, isError, refetch } = useOverview(userId, today);
  const updateTask = useUpdateTask(userId);

  async function toggleTask(taskId: string, status: string) {
    await updateTask.mutateAsync({ taskId, action: status === "completed" ? "reopen" : "complete" });
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>OVERVIEW</span>
          <h1 className={styles.title}>Today</h1>
          <p className={styles.subtitle}>{today} · Your day at a glance.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild><Link href="/app/planner">Planner</Link></Button>
          <Button asChild><Link href="/app/tasks">Tasks</Link></Button>
        </div>
      </div>

      {isLoading ? <div className="h-64 animate-pulse rounded-lg bg-muted" /> : isError || !data ? (
        <Card className="border-border bg-card"><CardContent className="py-6 space-y-3"><p className="text-sm text-destructive">Could not load overview.</p><Button variant="outline" onClick={() => void refetch()}>Retry</Button></CardContent></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ListTodo className="size-4" /> Tasks</CardTitle>
              <CardDescription>Today and overdue tasks.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {unavailable(data.tasks) ? <p className="text-sm text-muted-foreground">Tasks unavailable.</p> : (
                <>
                  {data.tasks.overdue.length === 0 && data.tasks.today.length === 0 ? <p className="text-sm text-muted-foreground">No tasks due today.</p> : null}
                  {data.tasks.overdue.slice(0, 5).map((task) => (
                    <div key={task.id} className="flex items-center gap-3">
                      <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={`Complete ${task.title}`} onClick={() => void toggleTask(task.id, task.status)}>
                        {task.status === "completed" ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}
                      </button>
                      <div className="min-w-0 flex-1"><Link href={`/app/tasks/${task.id}`} className="block truncate text-sm hover:underline">{task.title}</Link><p className="text-[11px] text-destructive">Overdue · {task.dueOn ?? task.scheduledOn}</p></div>
                    </div>
                  ))}
                  {data.tasks.today.slice(0, 8).map((task) => (
                    <div key={task.id} className="flex items-center gap-3">
                      <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={task.status === "completed" ? `Reopen ${task.title}` : `Complete ${task.title}`} onClick={() => void toggleTask(task.id, task.status)}>
                        {task.status === "completed" ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}
                      </button>
                      <div className="min-w-0 flex-1"><Link href={`/app/tasks/${task.id}`} className={cn("block truncate text-sm hover:underline", task.status === "completed" && "text-muted-foreground line-through")}>{task.title}</Link></div>
                      <Badge variant="secondary" className="capitalize">{task.priority}</Badge>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">{data.tasks.completedToday} completed today.</p>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-4" /> Habits</CardTitle>
              <CardDescription>Today&apos;s habit progress.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {unavailable(data.habits) ? <p className="text-sm text-muted-foreground">Habits unavailable.</p> : (
                <>
                  <div className="text-3xl font-semibold">{data.habits.completed}/{data.habits.scheduled}</div>
                  <p className="text-sm text-muted-foreground">scheduled opportunities completed today{data.habits.partial > 0 ? ` (${data.habits.partial} partial)` : ""}.</p>
                  <div className="flex gap-2"><Button variant="outline" asChild><Link href="/app/today">Open Today</Link></Button><Button variant="outline" asChild><Link href="/app/habits">Habits</Link></Button></div>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4" /> Timeline</CardTitle>
              <CardDescription>Next 7 days from the planner.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {unavailable(data.planner) ? <p className="text-sm text-muted-foreground">Planner unavailable.</p> : (
                <>
                  {[...data.planner.today, ...data.planner.next7Days].slice(0, 10).map((item) => (
                    <div key={item.key} className="flex items-center justify-between gap-3 text-sm border-b border-border py-1.5 last:border-b-0">
                      <div className="min-w-0"><p className="truncate font-medium">{item.title}</p><p className="text-[11px] text-muted-foreground capitalize">{item.kind} · {item.date}</p></div>
                    </div>
                  ))}
                  {[...(!unavailable(data.planner) ? data.planner.today : []), ...(!unavailable(data.planner) ? data.planner.next7Days : [])].length === 0 ? <p className="text-sm text-muted-foreground">Nothing scheduled in the next 7 days.</p> : null}
                  <Button variant="outline" asChild><Link href="/app/planner">Open planner</Link></Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><TrendingUp className="size-4" /> Finance & progress</CardTitle>
              <CardDescription>Available balance and upcoming obligations (next 30 days).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {unavailable(data.finance) ? <p className="text-sm text-muted-foreground">Finance summary unavailable.</p> : (
                <>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div><p className="text-muted-foreground text-xs">Current balance</p><p className="font-semibold">{data.finance.summary.currency} {data.finance.summary.totalCurrentBalance.toLocaleString()}</p></div>
                    <div><p className="text-muted-foreground text-xs">Available (after upcoming)</p><p className="font-semibold">{data.finance.summary.currency} {data.finance.summary.availableBalance.toLocaleString()}</p></div>
                    <div><p className="text-muted-foreground text-xs">Upcoming obligations (30d)</p><p className="font-semibold">{data.finance.summary.currency} {data.finance.summary.upcomingObligations30d.toLocaleString()}</p></div>
                    <div><p className="text-muted-foreground text-xs">Upcoming items</p><p className="font-semibold">{data.finance.summary.upcomingCount}</p></div>
                  </div>
                  <p className="text-xs text-muted-foreground">Read-only summary. Manage details in Finance.</p>
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" asChild><Link href="/app/finance">Finance</Link></Button>
                <Button variant="outline" asChild><Link href="/app/analytics">Analytics</Link></Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
