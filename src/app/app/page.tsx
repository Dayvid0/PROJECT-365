"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock3,
  Flame,
  ListTodo,
  Play,
  RotateCcw,
  Target,
  Timer,
  TriangleAlert,
  WalletCards,
} from "lucide-react";
import { useWorkspaceDisplayName, useWorkspaceUserId } from "@/components/providers/workspace-context";
import { FinanceAccountsLink, FinanceSummaryContent } from "@/components/finance/finance-summary";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useOverview } from "@/lib/hooks/use-overview";
import { useDailyQuote } from "@/lib/hooks/use-daily-quote";
import { useUpdateTask } from "@/lib/hooks/use-tasks";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { quoteSeed } from "@/lib/quotes/seed";
import { cn } from "@/lib/utils";
import styles from "./page.module.css";

function localDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The browser-local day is not known during SSR. Render the server snapshot ("")
// first and let React switch to the real local date after hydration, so the
// server and first client markup stay identical without requesting a different
// default date and refetching.
const subscribeToNothing = () => () => {};
const getServerDateKey = () => "";

function unavailable(value: unknown): value is { unavailable: true } {
  return Boolean(value && typeof value === "object" && "unavailable" in (value as Record<string, unknown>));
}

function fmtTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function fmtDate(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(date);
}

function fmtShortDate(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(date);
}

function fmtWeekday(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date);
}

function fmtDuration(totalSeconds: number): string {
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function habitStatusLabel(status: 1 | 0.5 | 0 | null): string {
  return status === 1 ? "Complete" : status === 0.5 ? "Partial" : status === 0 ? "Missed" : "Not checked in";
}

function plannerDayHref(date: string): string {
  return `/app/planner?view=day&date=${encodeURIComponent(date)}`;
}

function PulseTile({ label, value, sub, progress }: { label: string; value: string; sub?: string; progress?: number | null }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
      <dt className="text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
      {sub ? <dd className="mt-0.5 text-xs text-muted-foreground">{sub}</dd> : null}
      {progress != null ? (
        <div className={styles.habitBar} aria-hidden="true" style={{ marginTop: 8 }}>
          <div className={styles.habitBarFill} style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function SectionHeading({ icon: Icon, title, meta }: { icon: typeof CalendarDays; title: string; meta?: string }) {
  return (
    <div>
      <h2 className={styles.sectionTitle}><Icon aria-hidden="true" className="size-5" />{title}</h2>
      {meta ? <p className={styles.sectionMeta}>{meta}</p> : null}
    </div>
  );
}

export default function OverviewPage() {
  const userId = useWorkspaceUserId();
  const today = useSyncExternalStore(subscribeToNothing, localDateKey, getServerDateKey);
  const displayName = useWorkspaceDisplayName();

  const { data, isLoading, isError, refetch, isFetching } = useOverview(userId, today);
  // Same date/surface/seed as the Today card, so both pages show the same quote.
  // The hook renders its bundled fallback immediately; enabling only once the
  // browser-local date resolves keeps server/first-client markup identical.
  const { data: dailyQuote } = useDailyQuote({ date: today, surface: "today", seed: quoteSeed(userId), enabled: Boolean(today) });
  const updateTask = useUpdateTask(userId);
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);

  const name = displayName?.trim();
  const dateLabel = today ? fmtDate(today) : "Loading date…";

  // Time-of-day greeting, restored per owner. It is client-only (browser
  // local hour), so it renders after mount: server and first client markup
  // both omit it, avoiding the hydration mismatch the original greeting
  // caused. A minute interval keeps it correct across day-part boundaries.
  const [greeting, setGreeting] = useState<string | null>(null);
  useEffect(() => {
    const update = () => {
      const hour = new Date().getHours();
      const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
      const first = name?.split(/\s+/)[0];
      setGreeting(first ? `${part}, ${first}` : part);
    };
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [name]);

  async function toggleTask(taskId: string, status: string, label: string) {
    if (pendingTaskId) return;
    setTaskError(null);
    setPendingTaskId(taskId);
    try {
      await updateTask.mutateAsync({ taskId, action: status === "completed" ? "reopen" : "complete" });
      if (status !== "completed") {
        celebrateCompletion({ emoji: "🎉", label: `Task completed: ${label}` });
      }
    } catch {
      setTaskError(`Could not update “${label}”. Try again.`);
    } finally {
      setPendingTaskId(null);
    }
  }

  const tasks = data && !unavailable(data.tasks) ? data.tasks : null;
  const habits = data && !unavailable(data.habits) ? data.habits : null;
  const planner = data && !unavailable(data.planner) ? data.planner : null;
  const finance = data && !unavailable(data.finance) ? data.finance : null;
  const focus = data && !unavailable(data.focus) ? data.focus : null;
  const goals = data && !unavailable(data.goals) ? data.goals : null;
  const reading = data && !unavailable(data.reading) ? data.reading : null;
  const pulse = data && !unavailable(data.pulse) ? data.pulse : null;
  const plannerUnavailable = Boolean(data && unavailable(data.planner));
  const tasksUnavailable = Boolean(data && unavailable(data.tasks));
  const habitsUnavailable = Boolean(data && unavailable(data.habits));
  const focusUnavailable = Boolean(data && unavailable(data.focus));
  const goalsUnavailable = Boolean(data && unavailable(data.goals));
  const readingUnavailable = Boolean(data && unavailable(data.reading));
  const pulseUnavailable = Boolean(data && unavailable(data.pulse));
  const weekRateDelta =
    pulse && pulse.last7Days.habitRatePercent != null && pulse.last7Days.previousHabitRatePercent != null
      ? pulse.last7Days.habitRatePercent - pulse.last7Days.previousHabitRatePercent
      : null;
  const missedYesterday = pulse?.missedYesterday ?? [];
  const needsAttention = Boolean(pulse && (missedYesterday.length > 0 || pulse.overdueTaskCount > 0));
  const habitDays = habits?.today ?? [];
  const focusWeek = focus?.last7Days ?? [];
  const focusWeekTotal = focusWeek.reduce((sum, day) => sum + day.seconds, 0);
  const focusWeekMax = Math.max(0, ...focusWeek.map((day) => day.seconds));

  const overdue = tasks ? tasks.overdue.filter((t) => t.status !== "completed" && t.status !== "cancelled") : [];
  const overdueIds = new Set(overdue.map((t) => t.id));
  const dueToday = tasks ? tasks.today.filter((t) => t.status !== "completed" && t.status !== "cancelled" && t.dueOn === today && !overdueIds.has(t.id)) : [];

  const scheduleItems = planner ? planner.today : [];
  const timed = scheduleItems
    .filter((item) => !item.isAllDay && item.startMinute != null)
    .sort((a, b) => (a.startMinute ?? 0) - (b.startMinute ?? 0));
  const allDayOther = scheduleItems.filter((item) => (item.isAllDay || item.startMinute == null) && item.kind !== "habit");
  const allDayHabits = scheduleItems.filter((item) => (item.isAllDay || item.startMinute == null) && item.kind === "habit");
  const visibleSchedule = [...allDayOther, ...timed];
  const schedulePreview = visibleSchedule.slice(0, 8);
  const scheduleOverflow = Math.max(0, visibleSchedule.length - schedulePreview.length);

  const next7 = planner ? planner.next7Days : [];
  const nextCommitments = next7.filter((item) => item.kind !== "habit");
  const nextHabitDates = new Set(next7.filter((item) => item.kind === "habit").map((item) => item.date));
  const nextPreview = nextCommitments.slice(0, 5);
  const nextGrouped = nextPreview.reduce<Array<{ date: string; items: typeof nextPreview }>>((groups, item) => {
    const last = groups[groups.length - 1];
    if (last && last.date === item.date) last.items.push(item);
    else groups.push({ date: item.date, items: [item] });
    return groups;
  }, []);
  const hasHabitOnlyNextDays = [...nextHabitDates].some((date) => !nextCommitments.some((item) => item.date === date));

  const habitTotal = habits ? habits.scheduled : 0;
  const habitDone = habits ? habits.completed : 0;
  const habitPartial = habits ? habits.partial : 0;
  const habitOpen = Math.max(0, habitTotal - habitDone);

  const showLoading = !today || (isLoading && !data);
  const showFullError = Boolean(today && isError && !data);

  return (
    <div className={styles.page}>
      <Card style={{ gridColumn: "1 / -1" }}>
        <CardContent className="space-y-3 py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            {greeting ? <p className={styles.greeting}>{greeting}</p> : null}
            {today && dailyQuote ? (
              <figure className={cn(styles.quoteLine, "max-w-md shrink-0 text-right sm:pl-6")}>
                <blockquote className={styles.quoteText}>“{dailyQuote.text}”</blockquote>
                <figcaption className={styles.quoteCredit}>
                  {dailyQuote.author} ·{" "}
                  <a href={dailyQuote.attributionUrl} target="_blank" rel="noreferrer" className={styles.inlineLink}>QuoteSlate</a>
                </figcaption>
              </figure>
            ) : null}
          </div>
          <PageHeader
            eyebrow={greeting ? "Your workspace" : name ? `For ${name}` : "Your workspace"}
            title="Overview"
            description={dateLabel}
            actions={
              <Button asChild>
                <Link href="/app/tasks"><ListTodo className="size-4" aria-hidden="true" />Open Tasks</Link>
              </Button>
            }
          />
          <p className="sr-only" role="status" aria-live="polite">{showLoading ? "Loading overview…" : isFetching && data ? "Updating overview…" : ""}</p>
        </CardContent>
      </Card>

      {showLoading ? (
        <>
          <div className={styles.lead} aria-busy="true" aria-label="Loading schedule">
            <div className={cn(styles.skeleton, styles.skeletonLead)} aria-hidden="true" />
            <div className={cn(styles.skeleton, styles.skeletonSupport)} aria-hidden="true" />
            <div className={cn(styles.skeleton, styles.skeletonSupport)} aria-hidden="true" />
          </div>
          <div className={styles.support} aria-busy="true" aria-label="Loading focus">
            <div className={cn(styles.skeleton, styles.skeletonSupport)} aria-hidden="true" />
          </div>
          <div className={styles.lower} aria-busy="true" aria-label="Loading details">
            <div className={cn(styles.skeleton, styles.skeletonLower)} aria-hidden="true" />
            <div className={cn(styles.skeleton, styles.skeletonLower)} aria-hidden="true" />
          </div>
        </>
      ) : showFullError ? (
        <Card style={{ gridColumn: "1 / -1" }}>
          <CardContent className="space-y-3 py-6">
            <p className="text-sm text-destructive" role="alert">Could not load this overview.</p>
            <Button variant="outline" onClick={() => void refetch()}>Retry</Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card style={{ gridColumn: "1 / -1" }}>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
              <SectionHeading icon={Activity} title="Today at a glance" meta="How today is going, whether the week is holding, and what needs attention." />
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                <Link href="/app/insights" className={styles.inlineLink}>Insights</Link>
                <Link href="/app/analytics" className={styles.inlineLink}>Analytics</Link>
              </div>
            </CardHeader>
            <CardContent>
              {pulseUnavailable ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Today&apos;s summary unavailable right now.</p>
                  <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                </div>
              ) : pulse ? (
                <div className="space-y-4">
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <PulseTile
                      label="Habits today"
                      value={pulse.today.habitsScheduled > 0 ? `${pulse.today.habitsCompleted} of ${pulse.today.habitsScheduled}` : "—"}
                      sub={
                        pulse.today.habitsScheduled > 0
                          ? `${Math.round((pulse.today.habitsCompleted / pulse.today.habitsScheduled) * 100)}% complete${pulse.today.habitsPartial > 0 ? ` · ${pulse.today.habitsPartial} partial` : ""}`
                          : "Nothing scheduled today"
                      }
                      progress={pulse.today.habitsScheduled > 0 ? pulse.today.habitsCompleted / pulse.today.habitsScheduled : null}
                    />
                    <PulseTile
                      label="Tasks today"
                      value={`${pulse.today.tasksCompleted} done`}
                      sub={`${pulse.today.tasksDueOpen} open due${pulse.overdueTaskCount > 0 ? ` · ${pulse.overdueTaskCount} overdue` : ""}`}
                    />
                    <PulseTile
                      label="Focus today"
                      value={fmtDuration(pulse.today.focusSeconds)}
                      sub={`${fmtDuration(pulse.last7Days.focusSeconds)} this week`}
                    />
                    <PulseTile
                      label="Habits this week"
                      value={pulse.last7Days.habitRatePercent != null ? `${pulse.last7Days.habitRatePercent}%` : "—"}
                      sub={
                        pulse.last7Days.habitsScheduled > 0
                          ? `${pulse.last7Days.habitsCompleted} of ${pulse.last7Days.habitsScheduled} completed${
                              weekRateDelta == null
                                ? ""
                                : weekRateDelta > 0
                                  ? ` · up ${weekRateDelta} pts vs prior week`
                                  : weekRateDelta < 0
                                    ? ` · down ${-weekRateDelta} pts vs prior week`
                                    : " · same as prior week"
                            }`
                          : "No habits scheduled this week"
                      }
                    />
                    <PulseTile
                      label="Reading this week"
                      value={`${pulse.last7Days.readingPages} ${pulse.last7Days.readingPages === 1 ? "page" : "pages"}`}
                      sub={`${pulse.last7Days.readingMinutes} min read`}
                    />
                  </dl>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div
                      className="rounded-lg border border-border bg-muted/30 px-3 py-2.5"
                      style={needsAttention ? { borderColor: "var(--ethos-red)" } : undefined}
                    >
                      <p
                        className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] uppercase"
                        style={{ color: needsAttention ? "var(--color-missed)" : "var(--muted-foreground)" }}
                      >
                        {needsAttention ? (
                          <TriangleAlert className="size-3.5" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        )}
                        Needs attention
                      </p>
                      {needsAttention ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {missedYesterday.length > 0 ? (
                            <span className="text-xs text-muted-foreground">Missed yesterday:</span>
                          ) : null}
                          {missedYesterday.map((habit) => (
                            <Link
                              key={habit.habitId}
                              href={`/app/habits/${encodeURIComponent(habit.habitId)}`}
                              className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium transition-colors hover:border-[var(--ethos-red)]"
                            >
                              {habit.name}
                            </Link>
                          ))}
                          {pulse.overdueTaskCount > 0 ? (
                            <Link
                              href="/app/tasks"
                              className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold transition-colors hover:border-[var(--ethos-red)]"
                              style={{ color: "var(--color-missed)" }}
                            >
                              {pulse.overdueTaskCount} overdue task{pulse.overdueTaskCount === 1 ? "" : "s"}
                            </Link>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-sm text-muted-foreground">
                          Nothing needs attention — no habits missed yesterday and no overdue tasks.
                        </p>
                      )}
                    </div>
                    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-[var(--ethos-yellow)] uppercase">
                        <Flame className="size-3.5" aria-hidden="true" />
                        Current streaks
                      </p>
                      {pulse.streaks.length > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {pulse.streaks.map((streak) => (
                            <Link
                              key={streak.habitId}
                              href={`/app/habits/${encodeURIComponent(streak.habitId)}`}
                              className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium transition-colors hover:border-[var(--ethos-yellow)]"
                            >
                              {streak.name} ·{" "}
                              <span className="font-bold" style={{ color: "var(--ethos-yellow)" }}>
                                {streak.currentStreakDays}d
                              </span>
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-sm text-muted-foreground">
                          No active streaks yet — complete a habit two days running to start one.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <div className={styles.lead}>
            <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={CalendarDays} title="Today's schedule" meta="Your schedule, in order." />
                <Link href={plannerDayHref(today)} className={styles.inlineLink}>
                  Open {today ? fmtShortDate(today) : "today"} in Planner <ArrowUpRight className="inline size-3.5" aria-hidden="true" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {plannerUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Schedule unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : scheduleItems.length === 0 ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">Nothing scheduled for this day.</p>
                    <Button variant="outline" size="sm" asChild><Link href={plannerDayHref(today)}>Open Planner</Link></Button>
                  </div>
                ) : visibleSchedule.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No tasks or events scheduled for this day.</p>
                ) : (
                  <ol className={styles.scheduleList}>
                    {schedulePreview.map((item) => {
                      const done = (item.kind === "task" && item.status === "completed") || (item.kind === "habit" && item.status === 1);
                      const partial = item.kind === "habit" && item.status === 0.5;
                      const time = item.isAllDay || item.startMinute == null ? "All day" : fmtTime(item.startMinute);
                      const end = !item.isAllDay && item.endMinute != null ? fmtTime(item.endMinute) : null;
                      const state = item.kind === "task"
                        ? (item.status === "completed" ? "Completed" : item.status === "in_progress" ? "In progress" : "Open")
                        : item.kind === "habit"
                          ? (item.status === 1 ? "Complete" : item.status === 0.5 ? "Partial" : "Not checked in")
                          : null;
                      const meta = item.kind === "task"
                        ? `Task · ${state}`
                        : item.kind === "habit"
                          ? `Habit · ${state}`
                          : item.location
                            ? `Event · ${item.location}`
                            : "Event";
                      return (
                        <li key={item.key} className={styles.scheduleRow}>
                          <div className={styles.timeBlock}>
                            <p className={styles.timePrimary}>{time}</p>
                            {end ? <p className={styles.timeSecondary}>{end}</p> : null}
                          </div>
                          <div className="min-w-0">
                            <div className={styles.titleRow}>
                              <span aria-hidden="true" className={cn(styles.statusMarker, done ? styles.statusDone : partial ? styles.statusPartial : styles.statusOpen)} />
                              <div className="min-w-0">
                                <p className={cn(styles.itemTitle, done && styles.itemTitleDone)}>{item.title}</p>
                                <p className={styles.itemMeta}>
                                  {meta}
                                  {item.kind === "task" && (item.priority === "high" || item.priority === "urgent") ? ` · ${item.priority} priority` : ""}
                                </p>
                              </div>
                            </div>
                          </div>
                          <div className={styles.actionStack}>
                            {item.kind === "task" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`${item.status === "completed" ? "Reopen" : "Complete"} ${item.title}`}
                                disabled={pendingTaskId === item.id}
                                onClick={() => void toggleTask(item.id, item.status, item.title)}
                              >
                                {item.status === "completed" ? <RotateCcw className="size-4" /> : <Circle className="size-4" />}
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {scheduleOverflow > 0 ? <p className="text-sm text-muted-foreground">+{scheduleOverflow} more in planner.</p> : null}
                {planner && allDayHabits.length > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <span className="text-muted-foreground">
                      <span className="font-medium text-foreground">{allDayHabits.length}</span> all-day habit{allDayHabits.length === 1 ? "" : "s"} scheduled
                    </span>
                    <Link href="/app/today" className={styles.inlineLink}>Check in</Link>
                  </div>
                ) : null}
                {taskError ? <p className="text-sm text-destructive" role="alert">{taskError}</p> : null}
                {pendingTaskId ? <p className="text-sm text-muted-foreground" role="status">Saving…</p> : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={ListTodo} title="Deadlines" meta="Overdue and due today. Scheduled work stays in the schedule above." />
              </CardHeader>
              <CardContent className="space-y-4">
                {tasksUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Tasks unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : overdue.length === 0 && dueToday.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No overdue or due-today tasks.</p>
                ) : (
                  <ul className={styles.deadlineList}>
                    {overdue.map((task) => (
                      <li key={task.id} className={styles.deadlineRow}>
                        <div className="min-w-0">
                          <Link href={`/app/tasks/${task.id}`} className={cn(styles.itemTitle, "block hover:underline")}>{task.title}</Link>
                          <p className={cn(styles.deadlineMeta, styles.overdue)}>Overdue · {task.dueOn ?? task.scheduledOn ?? "No date"}</p>
                        </div>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Complete ${task.title}`} disabled={pendingTaskId === task.id} onClick={() => void toggleTask(task.id, task.status, task.title)}>
                          <Circle className="size-4" />
                        </Button>
                      </li>
                    ))}
                    {dueToday.map((task) => (
                      <li key={task.id} className={styles.deadlineRow}>
                        <div className="min-w-0">
                          <Link href={`/app/tasks/${task.id}`} className={cn(styles.itemTitle, "block hover:underline")}>{task.title}</Link>
                          <p className={cn(styles.deadlineMeta, styles.dueToday)}>Due today</p>
                        </div>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Complete ${task.title}`} disabled={pendingTaskId === task.id} onClick={() => void toggleTask(task.id, task.status, task.title)}>
                          <Circle className="size-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={CheckCircle2} title="Habit check-ins" meta="Today's scheduled habits." />
                <Link href="/app/today" className={styles.inlineLink}>Open Today</Link>
              </CardHeader>
              <CardContent>
                {habitsUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Habits unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : habitTotal === 0 ? (
                  <p className="text-sm text-muted-foreground">No habits scheduled for today.</p>
                ) : (
                  <div className="space-y-4">
                    {habitDays.length > 0 ? (
                      <ul className={styles.ringGrid}>
                        {habitDays.map((day) => {
                          const circumference = 2 * Math.PI * 15;
                          const label = habitStatusLabel(day.status);
                          const detail = day.scheduled > 1 ? `, ${day.completed} of ${day.scheduled} check-ins` : "";
                          return (
                            <li key={day.habitId} className="min-w-0">
                              <Link
                                href={`/app/habits/${encodeURIComponent(day.habitId)}`}
                                className={styles.ringItem}
                                aria-label={`${day.name}: ${label}${detail}`}
                              >
                                <svg viewBox="0 0 36 36" className={styles.ringSvg} aria-hidden="true" focusable="false">
                                  <circle cx="18" cy="18" r="15" className={styles.ringTrack} />
                                  {day.fraction > 0 ? (
                                    <circle
                                      cx="18"
                                      cy="18"
                                      r="15"
                                      className={day.status === 1 ? styles.ringDone : day.status === 0.5 ? styles.ringPartial : styles.ringOpen}
                                      strokeDasharray={`${Math.round(day.fraction * circumference)} ${Math.round(circumference)}`}
                                    />
                                  ) : null}
                                </svg>
                                <span className={styles.ringName}>{day.name}</span>
                                <span className={styles.ringStatus}>{label}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                    <div className={styles.habitSummary}>
                      <p className="text-sm text-foreground">
                        <span className="font-medium">{habitDone}</span> of <span className="font-medium">{habitTotal}</span> complete
                        {habitPartial > 0 ? <span className="text-muted-foreground"> · {habitPartial} partial</span> : null}
                        {habitOpen > 0 ? <span className="text-muted-foreground"> · {habitOpen} still open</span> : null}
                      </p>
                      <div className={styles.habitBar} aria-hidden="true">
                        <div className={styles.habitBarFill} style={{ width: `${Math.round((habitDone / habitTotal) * 100)}%` }} />
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={Timer} title="Focus this week" meta="Recorded focus time over the last 7 days." />
                <Link href="/app/focus" className={styles.inlineLink}>Open Focus <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {focusUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Focus unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : focusWeekTotal === 0 ? (
                  <p className="text-sm text-muted-foreground">No focus sessions in the last 7 days. <Link href="/app/focus" className={styles.inlineLink}>Open Focus</Link></p>
                ) : (
                  <>
                    <ul className={styles.focusChart} aria-label="Recorded focus time by day">
                      {focusWeek.map((day) => (
                        <li key={day.date} className={styles.focusBarWrap} aria-label={`${fmtWeekday(day.date)}: ${fmtDuration(day.seconds)}`}>
                          <div
                            className={cn(styles.focusBar, day.date === today && styles.focusBarToday)}
                            style={{ height: `${day.seconds > 0 && focusWeekMax > 0 ? Math.max(3, Math.round((day.seconds / focusWeekMax) * 100)) : 0}%` }}
                            aria-hidden="true"
                          />
                          <span className={styles.focusDayLabel} aria-hidden="true">{day.date === today ? "Today" : fmtWeekday(day.date)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">{fmtDuration(focusWeekTotal)}</span> recorded in the last 7 days. Elapsed time from sessions; breaks excluded.
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
          <aside className={styles.support} aria-label="Focus and context">
            <div data-workspace-tone="ink" className={styles.focusPanel}>
              <div className={styles.focusEyebrow}><Timer className="size-4" aria-hidden="true" />Focus</div>
              {focusUnavailable ? (
                <div>
                  <p className={styles.focusBody}>Focus unavailable right now.</p>
                  <button type="button" className={styles.focusRetry} onClick={() => void refetch()}>Retry</button>
                </div>
              ) : focus?.active ? (
                <>
                  <p className={styles.focusState}>{focus.active.status === "paused" ? "Paused" : "Running"}</p>
                  <p className={styles.focusTitle}>{focus.active.label || "Focus session"}</p>
                  <p className={styles.focusBody}>
                    {focus.active.linkedEntityType ? `Linked to a ${focus.active.linkedEntityType}.` : "No linked record."}
                  </p>
                  <div className={styles.focusActions}>
                    <Button asChild className="w-full">
                      <Link href="/app/focus"><Play className="size-4" aria-hidden="true" />{focus.active.status === "paused" ? "Resume in Focus" : "Open Focus"}</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className={styles.focusState}>Ready</p>
                  <p className={styles.focusTitle}>Make room for one thing</p>
                  <p className={styles.focusBody}>Start a focus session when you want a protected block of time.</p>
                  <div className={styles.focusActions}>
                    <Button asChild className="w-full">
                      <Link href="/app/focus"><Timer className="size-4" aria-hidden="true" />Open Focus</Link>
                    </Button>
                  </div>
                </>
              )}
            </div>

          <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={BookOpen} title="Continue reading" meta="From your reading hub." />
                <Link href="/app/reading" className={styles.inlineLink}>Open Reading <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {readingUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Reading unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : !reading || !reading.current ? (
                  <p className="text-sm text-muted-foreground">No book in progress. <Link href="/app/reading" className={styles.inlineLink}>Open Reading</Link></p>
                ) : (
                  <div className="space-y-2">
                    <div className="min-w-0">
                      <Link href="/app/reading" className={cn(styles.itemTitle, "block hover:underline")}>{reading.current.title}</Link>
                      <p className={styles.itemMeta}>
                        {reading.current.author}
                        {reading.current.totalPages > 0 ? ` · Page ${reading.current.currentPage} of ${reading.current.totalPages}` : ` · Page ${reading.current.currentPage}`}
                        {reading.current.progressPercent != null ? ` · ${reading.current.progressPercent}%` : ""}
                      </p>
                      {reading.current.progressPercent != null ? (
                        <div
                          className={`${styles.habitBar} mt-2`}
                          role="progressbar"
                          aria-valuenow={reading.current.progressPercent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${reading.current.title}: ${reading.current.progressPercent}% read`}
                        >
                          <div className={styles.habitBarFill} style={{ width: `${reading.current.progressPercent}%` }} />
                        </div>
                      ) : null}
                      {reading.current.lastSession ? (
                        <p className={styles.compactMeta}>
                          Last read {fmtShortDate(reading.current.lastSession.date)} · {reading.current.lastSession.pagesRead} pages · {reading.current.lastSession.minutes} min
                        </p>
                      ) : null}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

<Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={Target} title="Upcoming goals" meta="Active personal goals with recorded progress." />
                <Link href="/app/goals" className={styles.inlineLink}>Open Goals <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {goalsUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Goals unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : !goals || goals.active.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No active goals. <Link href="/app/goals" className={styles.inlineLink}>Open Goals</Link></p>
                ) : (
                  <ul className={styles.compactList}>
                    {goals.active.map((goal) => (
                      <li key={goal.id} className={styles.compactRow}>
                        <div className="min-w-0 flex-1">
                          <Link href="/app/goals" className={cn(styles.itemTitle, "block hover:underline")}>{goal.title}</Link>
                          <p className={styles.compactMeta}>
                            {goal.progressText}
                            {goal.progressPercent != null ? ` · ${goal.progressPercent}%` : ""}
                            {` · ${goal.milestonesDone}/${goal.milestonesTotal} milestones`}
                            {goal.nextMilestoneTitle ? ` · Next: ${goal.nextMilestoneTitle}${goal.nextMilestoneDueDate ? ` (${goal.nextMilestoneDueDate})` : ""}` : ""}
                            {goal.targetDate ? ` · Target ${goal.targetDate}` : ""}
                          </p>
                          <div
                            className={`${styles.habitBar} mt-2`}
                            role="progressbar"
                            aria-valuenow={goal.progressPercent ?? undefined}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={goal.progressPercent == null ? `${goal.title}: no measurable progress` : `${goal.title}: ${goal.progressPercent}% complete`}
                          >
                            <div className={styles.habitBarFill} style={{ width: `${goal.progressPercent ?? 0}%` }} />
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </aside>

          <div className={styles.lower}>
            <Card style={{ gridColumn: "1 / -1" }}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading icon={Clock3} title="Next 7 days" meta="Dated commitments first. Routine habits stay summarized." />
                <Link href="/app/planner" className={styles.inlineLink}>Open Planner <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {plannerUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Upcoming schedule unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : nextCommitments.length === 0 && !hasHabitOnlyNextDays ? (
                  <p className="text-sm text-muted-foreground">No dated commitments in the next 7 days.</p>
                ) : nextCommitments.length === 0 && hasHabitOnlyNextDays ? (
                  <p className="text-sm text-muted-foreground">No dated tasks or events in the next 7 days. Routine habit opportunities are scheduled.</p>
                ) : (
                  <div className="space-y-4">
                    {nextGrouped.map((group) => (
                      <div key={group.date}>
                        <p className="mb-2 text-xs font-medium tracking-[0.06em] text-muted-foreground uppercase">{fmtShortDate(group.date)}</p>
                        <ul className={styles.compactList}>
                          {group.items.map((item) => (
                            <li key={item.key} className={styles.compactRow}>
                              <div className="min-w-0">
                                <p className={styles.itemTitle}>{item.title}</p>
                                <p className={styles.compactMeta}>
                                  {item.kind === "task" ? "Task" : "Event"}
                                  {!item.isAllDay && item.startMinute != null ? ` · ${fmtTime(item.startMinute)}` : item.isAllDay ? " · All day" : ""}
                                </p>
                              </div>
                              <Link href={plannerDayHref(item.date)} className={cn(styles.inlineLink, "shrink-0 self-start text-sm")}>Open</Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    {nextCommitments.length > nextPreview.length ? (
                      <p className="text-sm text-muted-foreground">+{nextCommitments.length - nextPreview.length} more dated commitments in Planner.</p>
                    ) : null}
                  </div>
                )}
                {nextCommitments.length > 0 && hasHabitOnlyNextDays ? <p className="text-sm text-muted-foreground">Routine habit opportunities are also scheduled this week.</p> : null}
              </CardContent>
            </Card>

            

            

            

            <Card style={{ gridColumn: "1 / -1" }}>
              <CardHeader>
                <SectionHeading icon={WalletCards} title="Recorded balances" meta="Recorded amounts from your accounts. No live or safe-to-spend estimate." />
              </CardHeader>
              <CardContent className="space-y-4">
                {finance ? (
                  <FinanceSummaryContent summary={finance.summary} />
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Finance summary unavailable.</p>
                    <div className="flex flex-wrap gap-3">
                      <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                      <FinanceAccountsLink />
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border/70 pt-3 text-sm">
                  <Link href="/app/finance" className={styles.inlineLink}>Open Finance</Link>
                  <Link href="/app/insights" className={styles.inlineLink}>Open Insights</Link>
                  <Link href="/app/analytics" className={styles.inlineLink}>Open Analytics</Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
