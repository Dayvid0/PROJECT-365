"use client";

import Link from "next/link";
import { CalendarDays, CheckCircle2, Circle, Clock3, ListTodo, Play, Plus, Timer, TrendingUp, WalletCards } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useOverview } from "@/lib/hooks/use-overview";
import { useUpdateTask } from "@/lib/hooks/use-tasks";
import { useBootstrap } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

function localDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function unavailable(value: unknown): value is { unavailable: true } {
  return Boolean(value && typeof value === "object" && "unavailable" in (value as Record<string, unknown>));
}

function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function OverviewPage() {
  const userId = useWorkspaceUserId();
  const today = localDateKey();
  const { data, isLoading, isError, refetch } = useOverview(userId, today);
  const updateTask = useUpdateTask(userId);
  const { data: bootstrap } = useBootstrap(userId);
  const name = bootstrap?.user?.name?.trim() || "there";
  const greeting = `${greetingForHour(new Date().getHours())}, ${name}`;

  async function toggleTask(taskId: string, status: string) {
    await updateTask.mutateAsync({ taskId, action: status === "completed" ? "reopen" : "complete" });
  }

  const tasks = data && !unavailable(data.tasks) ? data.tasks : null;
  const habits = data && !unavailable(data.habits) ? data.habits : null;
  const planner = data && !unavailable(data.planner) ? data.planner : null;
  const finance = data && !unavailable(data.finance) ? data.finance : null;
  const focus = data && !unavailable(data.focus) ? data.focus : null;

  const attentionCount = (tasks?.overdue.length ?? 0) + (tasks?.today.filter((t) => t.status !== "completed").length ?? 0) + Math.max(0, (habits?.scheduled ?? 0) - (habits?.completed ?? 0));

  return (
    <div className={cn("space-y-6", styles.page)}>
      <div className={cn("flex flex-wrap items-start justify-between gap-4", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>OVERVIEW</span>
          <h1 className={styles.title}>{greeting}</h1>
          <p className={styles.subtitle}>{today} · Here’s what matters today.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link href="/app/tasks"><Plus className="size-4" /> Add task</Link></Button>
          <Button variant="outline" asChild><Link href="/app/today"><CheckCircle2 className="size-4" /> Log habit</Link></Button>
          <Button variant="outline" asChild><Link href="/app/focus"><Timer className="size-4" /> Start focus</Link></Button>
          <Button variant="outline" asChild><Link href="/app/finance"><WalletCards className="size-4" /> Add transaction</Link></Button>
        </div>
      </div>

      {isLoading ? <div className="h-64 animate-pulse rounded-lg bg-muted" /> : isError || !data ? (
        <Card className="border-border bg-card"><CardContent className="py-6 space-y-3"><p className="text-sm text-destructive">Could not load overview.</p><Button variant="outline" onClick={() => void refetch()}>Retry</Button></CardContent></Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
          <div className="space-y-4">
            <Card className="border-border bg-card">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2"><ListTodo className="size-4" /> Needs attention</CardTitle>
                    <CardDescription>Overdue, due today, and habits still due.</CardDescription>
                  </div>
                  <Badge variant={attentionCount > 0 ? "default" : "secondary"}>{attentionCount} open</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {tasks ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between"><p className="text-sm font-medium">Tasks</p><Link href="/app/tasks" className="text-xs text-muted-foreground hover:underline">Open tasks</Link></div>
                    {tasks.overdue.length === 0 && tasks.today.filter((t) => t.status !== "completed").length === 0 ? (
                      <p className="text-sm text-muted-foreground">No overdue or due-today tasks. <Link href="/app/tasks" className="underline underline-offset-2">Add one</Link> if needed.</p>
                    ) : (
                      <div className="space-y-2">
                        {tasks.overdue.slice(0, 4).map((task) => (
                          <div key={task.id} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                            <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={`Complete ${task.title}`} onClick={() => void toggleTask(task.id, task.status)}>
                              <Circle className="size-4" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <Link href={`/app/tasks/${task.id}`} className="block truncate text-sm hover:underline">{task.title}</Link>
                              <p className="text-[11px] text-destructive">Overdue · {task.dueOn ?? task.scheduledOn ?? "no date"}</p>
                            </div>
                            <Badge variant="outline" className="capitalize">{task.priority}</Badge>
                          </div>
                        ))}
                        {tasks.today.filter((t) => t.status !== "completed").slice(0, 5).map((task) => (
                          <div key={task.id} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                            <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={`Complete ${task.title}`} onClick={() => void toggleTask(task.id, task.status)}>
                              <Circle className="size-4" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <Link href={`/app/tasks/${task.id}`} className="block truncate text-sm hover:underline">{task.title}</Link>
                              <p className="text-[11px] text-muted-foreground">Due today</p>
                            </div>
                            <Badge variant="secondary" className="capitalize">{task.priority}</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : <p className="text-sm text-muted-foreground">Tasks unavailable.</p>}

                <div className="border-t border-border pt-3">
                  <div className="flex items-center justify-between"><p className="text-sm font-medium">Habits due</p><Link href="/app/today" className="text-xs text-muted-foreground hover:underline">Log habits</Link></div>
                  {habits ? (
                    habits.scheduled === 0 ? <p className="mt-2 text-sm text-muted-foreground">No habits scheduled for today.</p> : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        {Math.max(0, habits.scheduled - habits.completed)} not fully completed · {habits.completed}/{habits.scheduled} completed{habits.partial > 0 ? ` · ${habits.partial} partial` : ""}.
                      </p>
                    )
                  ) : <p className="mt-2 text-sm text-muted-foreground">Habits unavailable.</p>}
                </div>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4" /> Coming up</CardTitle>
                    <CardDescription>Today’s scheduled commitments.</CardDescription>
                  </div>
                  <Link href="/app/planner" className="text-xs text-muted-foreground hover:underline">Open planner</Link>
                </div>
              </CardHeader>
              <CardContent>
                {planner ? (
                  planner.today.length === 0 ? <p className="text-sm text-muted-foreground">Nothing scheduled for today. <Link href="/app/planner" className="underline underline-offset-2">Plan your day</Link>.</p> : (
                    <div className="space-y-2">
                      {planner.today.slice(0, 6).map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{item.title}</p>
                            <p className="text-[11px] text-muted-foreground capitalize">{item.kind}{item.startMinute != null ? ` · ${String(Math.floor(item.startMinute/60)).padStart(2,"0")}:${String(item.startMinute%60).padStart(2,"0")}` : ""}</p>
                          </div>
                          <Badge variant="outline" className="capitalize">{(item.kind === "task" || item.kind === "habit") ? item.status : (item.isAllDay ? "all day" : "event")}</Badge>
                        </div>
                      ))}
                      {planner.today.length > 6 ? <p className="text-xs text-muted-foreground">+{planner.today.length - 6} more in planner.</p> : null}
                    </div>
                  )
                ) : <p className="text-sm text-muted-foreground">Planner unavailable.</p>}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            <Card className="border-border bg-card">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2"><Timer className="size-4" /> Working on now</CardTitle>
                <CardDescription>Active or resumable focus session.</CardDescription>
              </CardHeader>
              <CardContent>
                {focus ? (
                  focus.active ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Badge>{focus.active.status}</Badge>
                        <span className="text-sm font-medium">{focus.active.label || "Focus session"}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{focus.active.linkedEntityType ? `Linked to ${focus.active.linkedEntityType}` : "No linked record"}{focus.active.note ? ` · ${focus.active.note}` : ""}</p>
                      <Button asChild className="w-full"><Link href="/app/focus"><Play className="size-4" /> {focus.active.status === "paused" ? "Resume focus" : "Open focus session"}</Link></Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">No active focus session.</p>
                      <Button variant="outline" asChild className="w-full"><Link href="/app/focus"><Timer className="size-4" /> Start focus</Link></Button>
                    </div>
                  )
                ) : <p className="text-sm text-muted-foreground">Focus unavailable.</p>}
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2"><TrendingUp className="size-4" /> Progress snapshot</CardTitle>
                <CardDescription>Compact, real indicators.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Tasks completed today</span><span className="font-medium">{tasks ? tasks.completedToday : "—"}</span></div>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Habits completed</span><span className="font-medium">{habits ? `${habits.completed}/${habits.scheduled}` : "—"}</span></div>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Focus status</span><span className="font-medium">{focus?.active ? (focus.active.status === "paused" ? "Paused" : "Running") : "None"}</span></div>
                <div className="border-t border-border pt-3">
                  <div className="flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Account balance</span><span className="font-medium">{finance ? `${finance.summary.currency} ${(finance.summary.availableBalance / 100).toLocaleString()}` : "—"}</span></div>
                  <p className="mt-1 text-[11px] text-muted-foreground">Current liquid account balances after recorded transactions. Excludes savings and does not represent safe-to-spend money.</p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="ghost" size="sm" asChild><Link href="/app/insights">Insights</Link></Button>
                  <Button variant="ghost" size="sm" asChild><Link href="/app/analytics">Analytics</Link></Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
