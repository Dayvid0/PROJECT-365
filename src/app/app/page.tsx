"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock3,
  ListTodo,
  Play,
  Plus,
  Timer,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { FinanceAccountsLink, FinanceSummaryContent } from "@/components/finance/finance-summary";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { PageHeader } from "@/components/ui/page-header";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

function fmtTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")}${suffix}`;
}

function fmtDate(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
}

function statusLabel(position: "overdue" | "today" | "habit"): string {
  if (position === "overdue") return "Overdue";
  if (position === "habit") return "Habit";
  return "Due today";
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

  const openTodayTasks = tasks?.today.filter((t) => t.status !== "completed") ?? [];
  const attentionCount =
    (tasks?.overdue.length ?? 0) +
    openTodayTasks.length +
    Math.max(0, (habits?.scheduled ?? 0) - (habits?.completed ?? 0));
  const habitPercentage = habits && habits.scheduled > 0
    ? Math.round((habits.completed / habits.scheduled) * 100)
    : 0;

  // Habit projections are all-day and can be numerous. Keep the hero schedule
  // focused on timed work, then summarize all-day habits as one row so timed
  // tasks and events are never pushed out of view.
  const schedule = planner
    ? (() => {
        const timed = planner.today.filter((item) => !item.isAllDay && item.startMinute != null);
        const allDayOther = planner.today.filter(
          (item) => (item.isAllDay || item.startMinute == null) && item.kind !== "habit"
        );
        const allDayHabits = planner.today.filter(
          (item) => (item.isAllDay || item.startMinute == null) && item.kind === "habit"
        );
        return { visible: [...timed, ...allDayOther], allDayHabits };
      })()
    : null;

  return (
    <div className={cn("space-y-8", styles.page)}>
      <PageHeader
        eyebrow="Overview"
        title={greeting}
        description={`${fmtDate(today)} · Here’s what matters today.`}
        actions={
          <>
            <Button asChild>
              <Link href="/app/tasks">
                <Plus className="size-4" /> Add task
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/app/today">
                <CheckCircle2 className="size-4" /> Log habit
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/app/focus">
                <Timer className="size-4" /> Start focus
              </Link>
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <div className="h-80 animate-pulse rounded-xl bg-muted" />
          <div className="h-80 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : isError || !data ? (
        <Card>
          <CardContent className="space-y-3 py-6">
            <p className="text-sm text-destructive">Could not load overview.</p>
            <Button variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
            <p><FinanceAccountsLink /></p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            {/* Today's schedule — the hero surface. */}
            <Card>
              <CardHeader className="flex-row items-baseline justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 font-serif text-2xl font-medium">
                    <CalendarDays className="size-5 text-[var(--accent-icon)]" />
                    Today
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">Your schedule, in order.</p>
                </div>
                <Link
                  href="/app/planner"
                  className="inline-flex items-center gap-1 text-sm font-medium text-[var(--label-accent)] hover:underline"
                >
                  Open planner <ArrowUpRight className="size-3.5" />
                </Link>
              </CardHeader>
              <CardContent>
                {planner ? (
                  planner.today.length === 0 ? (
                    <div className="flex flex-col items-start gap-3 py-6">
                      <p className="text-sm text-muted-foreground">
                        Nothing scheduled yet. Give the day a shape.
                      </p>
                      <Button variant="outline" size="sm" asChild>
                        <Link href="/app/planner">Plan your day</Link>
                      </Button>
                    </div>
                  ) : schedule!.visible.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No timed tasks or events today. Your all-day habits are ready to check in.
                    </p>
                  ) : (
                    <ol className="divide-y divide-border/70">
                      {schedule!.visible.slice(0, 8).map((item) => {
                        const done =
                          (item.kind === "task" && item.status === "completed") ||
                          (item.kind === "habit" && item.status === 1);
                        const partial = item.kind === "habit" && item.status === 0.5;
                        return (
                          <li key={item.id} className="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
                            <div className="w-20 shrink-0 pt-0.5 text-right">
                              <p className="text-sm font-semibold tabular-nums">
                                {item.isAllDay || item.startMinute == null ? "All day" : fmtTime(item.startMinute)}
                              </p>
                              {!item.isAllDay && item.endMinute != null ? (
                                <p className="text-xs text-muted-foreground tabular-nums">{fmtTime(item.endMinute)}</p>
                              ) : null}
                            </div>
                            <span
                              aria-hidden="true"
                              className={cn(
                                "mt-1.5 size-2.5 shrink-0 rounded-full ring-4",
                                done
                                  ? "bg-[var(--color-complete)] ring-[color-mix(in_oklab,var(--color-complete)_18%,transparent)]"
                                  : partial
                                    ? "bg-[var(--color-partial)] ring-[color-mix(in_oklab,var(--color-partial)_18%,transparent)]"
                                    : "bg-[var(--sage)] ring-[color-mix(in_oklab,var(--sage)_16%,transparent)]"
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <p
                                className={cn(
                                  "truncate text-sm font-medium",
                                  done && "text-muted-foreground line-through"
                                )}
                              >
                                {item.title}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground capitalize">
                                {item.kind === "task"
                                  ? item.priority
                                  : item.kind === "habit"
                                    ? `${item.status === 1 ? "Complete" : item.status === 0.5 ? "Partial" : "Not checked in"}`
                                    : item.location || "Event"}
                              </p>
                            </div>
                            {item.kind === "task" ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Complete ${item.title}`}
                                onClick={() => void toggleTask(item.id, item.status)}
                                className="text-muted-foreground"
                              >
                                <Circle className="size-4" />
                              </Button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ol>
                  )
                ) : (
                  <p className="text-sm text-muted-foreground">Planner unavailable.</p>
                )}
                {planner && schedule!.visible.length > 8 ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    +{schedule!.visible.length - 8} more in planner.
                  </p>
                ) : null}
                {planner && schedule!.allDayHabits.length > 0 ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <span className="text-muted-foreground">
                      <span className="font-medium text-foreground">{schedule!.allDayHabits.length}</span>{" "}
                      all-day habit{schedule!.allDayHabits.length === 1 ? "" : "s"}
                    </span>
                    <Link href="/app/today" className="font-medium text-[var(--label-accent)] hover:underline">
                      Check in
                    </Link>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {/* Risks and loose ends. */}
            <Card>
              <CardHeader className="flex-row items-baseline justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 font-serif text-2xl font-medium">
                    <ListTodo className="size-5 text-[var(--accent-icon)]" />
                    Needs attention
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">Overdue, due today, and habits still open.</p>
                </div>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                    attentionCount > 0
                      ? "bg-[var(--status-partial-surface)] text-[var(--status-partial-foreground)]"
                      : "bg-[var(--status-done-surface)] text-[var(--status-done-foreground)]"
                  )}
                >
                  {attentionCount > 0 ? `${attentionCount} open` : "Clear"}
                </span>
              </CardHeader>
              <CardContent className="space-y-4">
                {tasks ? (
                  tasks.overdue.length === 0 && openTodayTasks.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No overdue or due-today tasks.{" "}
                      <Link href="/app/tasks" className="underline underline-offset-2">
                        Add one
                      </Link>{" "}
                      if needed.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {tasks.overdue.slice(0, 4).map((task) => (
                        <li
                          key={task.id}
                          className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50"
                        >
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            aria-label={`Complete ${task.title}`}
                            onClick={() => void toggleTask(task.id, task.status)}
                          >
                            <Circle className="size-4" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <Link href={`/app/tasks/${task.id}`} className="block truncate text-sm hover:underline">
                              {task.title}
                            </Link>
                            <p className="text-xs text-[var(--color-missed)]">
                              {statusLabel("overdue")} · {task.dueOn ?? task.scheduledOn ?? "no date"}
                            </p>
                          </div>
                        </li>
                      ))}
                      {openTodayTasks.slice(0, 5).map((task) => (
                        <li
                          key={task.id}
                          className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50"
                        >
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            aria-label={`Complete ${task.title}`}
                            onClick={() => void toggleTask(task.id, task.status)}
                          >
                            <Circle className="size-4" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <Link href={`/app/tasks/${task.id}`} className="block truncate text-sm hover:underline">
                              {task.title}
                            </Link>
                            <p className="text-xs text-muted-foreground">{statusLabel("today")}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <p className="text-sm text-muted-foreground">Tasks unavailable.</p>
                )}

                <div className="border-t border-border/70 pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">Habits</p>
                      {habits ? (
                        habits.scheduled === 0 ? (
                          <p className="mt-1 text-sm text-muted-foreground">No habits scheduled for today.</p>
                        ) : (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {habits.completed}/{habits.scheduled} complete
                            {habits.partial > 0 ? ` · ${habits.partial} partial` : ""}
                          </p>
                        )
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground">Habits unavailable.</p>
                      )}
                    </div>
                    <Link href="/app/today" className="text-sm font-medium text-[var(--label-accent)] hover:underline">
                      Log habits
                    </Link>
                  </div>
                  {habits && habits.scheduled > 0 ? (
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-[var(--accent-icon)] transition-[width] duration-300"
                        style={{ width: `${habitPercentage}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </div>

          <aside className="min-w-0 space-y-6">
            {/* Focus status. */}
            <div className="rounded-xl bg-[var(--ink)] p-6 text-[var(--cream)] shadow-sm">
              <div className="flex items-center gap-2 text-[var(--lime)]">
                <Timer className="size-4" />
                <span className="text-[0.6875rem] font-semibold tracking-[0.16em] uppercase">Focus</span>
              </div>
              {focus ? (
                focus.active ? (
                  <div className="mt-4 space-y-4">
                    <div>
                      <p className="text-xs text-[var(--rail-muted)] uppercase tracking-[0.14em]">
                        {focus.active.status === "paused" ? "Paused" : "In progress"}
                      </p>
                      <p className="mt-1 truncate font-serif text-xl">
                        {focus.active.label || "Focus session"}
                      </p>
                      <p className="mt-1 text-xs text-[var(--rail-muted)]">
                        {focus.active.linkedEntityType ? `Linked to ${focus.active.linkedEntityType}` : "No linked record"}
                        {focus.active.note ? ` · ${focus.active.note}` : ""}
                      </p>
                    </div>
                    <Button asChild className="w-full">
                      <Link href="/app/focus">
                        <Play className="size-4" />
                        {focus.active.status === "paused" ? "Resume focus" : "Open session"}
                      </Link>
                    </Button>
                  </div>
                ) : (
                  <div className="mt-4 space-y-4">
                    <p className="text-sm text-[var(--rail-muted)]">
                      No active session. Protect a block of time.
                    </p>
                    <Button asChild className="w-full">
                      <Link href="/app/focus">
                        <Timer className="size-4" /> Start focus
                      </Link>
                    </Button>
                  </div>
                )
              ) : (
                <p className="mt-4 text-sm text-[var(--rail-muted)]">Focus unavailable.</p>
              )}
            </div>

            {/* Progress snapshot. */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-serif text-2xl font-medium">
                  <TrendingUp className="size-5 text-[var(--accent-icon)]" />
                  Snapshot
                </CardTitle>
                <p className="text-sm text-muted-foreground">Real numbers from today.</p>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid grid-cols-2 gap-x-4 gap-y-5">
                  <StatCard
                    label="Tasks done"
                    value={tasks ? tasks.completedToday : "—"}
                  />
                  <StatCard
                    label="Habits"
                    value={habits ? `${habits.completed}/${habits.scheduled}` : "—"}
                  />
                  <StatCard
                    label="Focus"
                    value={focus?.active ? (focus.active.status === "paused" ? "Paused" : "Live") : "Idle"}
                  />
                  <StatCard
                    label="Attention"
                    value={attentionCount}
                  />
                </div>
                <section aria-labelledby="overview-finance-heading" className="space-y-3 border-t border-border/70 pt-4">
                  <h3 id="overview-finance-heading" className="flex items-center gap-2 text-sm font-medium">
                    <WalletCards className="size-4 text-muted-foreground" aria-hidden="true" /> Recorded balances
                  </h3>
                  <FinanceSummaryContent summary={finance?.summary} compact />
                </section>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" asChild>
                    <Link href="/app/insights">Insights</Link>
                  </Button>
                  <Button variant="ghost" size="sm" asChild>
                    <Link href="/app/analytics">Analytics</Link>
                  </Button>
                  <Button variant="ghost" size="sm" asChild>
                    <Link href="/app/finance">Finance</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>

            {planner && planner.next7Days.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 font-serif text-2xl font-medium">
                    <Clock3 className="size-5 text-[var(--accent-icon)]" />
                    Next 7 days
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="divide-y divide-border/70">
                    {planner.next7Days.slice(0, 5).map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{item.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(
                              new Date(`${item.date}T12:00:00`)
                            )}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground capitalize">{item.kind}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}
