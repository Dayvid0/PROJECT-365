"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Circle,
  Clock3,
  Play,
  RotateCcw,
  Timer,
  TriangleAlert,
  WalletCards,
} from "lucide-react";
import { useWorkspaceDisplayName, useWorkspaceUserId } from "@/components/providers/workspace-context";
import { FinanceAccountsLink, FinanceSummaryContent } from "@/components/finance/finance-summary";
import { QuickAddMenu } from "@/components/overview/quick-add-menu";
import { Button } from "@/components/ui/button";
import { StreakFlame } from "@/components/brand/streak-flame";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useOverview } from "@/lib/hooks/use-overview";
import { useDailyQuote } from "@/lib/hooks/use-daily-quote";
import { useUpdateTask } from "@/lib/hooks/use-tasks";
import { BookArt } from "@/lib/reading/book-cover";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { quoteSeed } from "@/lib/quotes/seed";
import { cn } from "@/lib/utils";
import styles from "./page.module.css";

function greetingForHour(hour: number): string {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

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

function fmtMobileDate(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" }).format(date);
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

function PulseTile({ label, value, sub, className }: { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className={cn(styles.pulseTile, className)}>
      <dt className={styles.pulseLabel}>{label}</dt>
      <dd className={styles.pulseValue}>{value}</dd>
      {sub ? <dd className={styles.pulseSub}>{sub}</dd> : null}
    </div>
  );
}

function SectionHeading({ icon: Icon, title, meta }: { icon?: typeof CalendarDays; title: string; meta?: string }) {
  return (
    <div>
      <h2 className={styles.sectionTitle}>{Icon ? <Icon aria-hidden="true" className="size-5" /> : null}{title}</h2>
      {meta ? <p className={styles.sectionMeta}>{meta}</p> : null}
    </div>
  );
}

export default function OverviewPage() {
  const userId = useWorkspaceUserId();
  const today = useSyncExternalStore(subscribeToNothing, localDateKey, getServerDateKey);
  const displayName = useWorkspaceDisplayName();

  const { data, isLoading, isError, error, refetch, isFetching } = useOverview(userId, today);
  // Same date/surface/seed as the Today card, so both pages show the same quote.
  // The hook renders its bundled fallback immediately; enabling only once the
  // browser-local date resolves keeps server/first-client markup identical.
  const { data: dailyQuote } = useDailyQuote({ date: today, surface: "today", seed: quoteSeed(userId), enabled: Boolean(today) });
  const updateTask = useUpdateTask(userId);
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);

  const name = displayName?.trim();
  const dateLabel = today ? fmtDate(today) : "Loading date…";
  const mobileDateLabel = today ? fmtMobileDate(today) : "Loading date…";

  // Time-of-day greeting, restored per owner. It is client-only (browser
  // local hour), so it renders after mount: server and first client markup
  // both omit it, avoiding the hydration mismatch the original greeting
  // caused. A minute interval keeps it correct across day-part boundaries.
  const [greeting, setGreeting] = useState<string | null>(null);
  useEffect(() => {
    const update = () => {
      const part = greetingForHour(new Date().getHours());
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
  const topStreak = pulse && pulse.streaks.length > 0 ? pulse.streaks[0] : null;
  const nextStreakMilestone = topStreak
    ? [7, 14, 30, 60, 90, 180, 365].find((m) => m > topStreak.currentStreakDays) ?? null
    : null;
  const streakRest = pulse ? pulse.streaks.slice(1) : [];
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
  const habitOpen = Math.max(0, habitTotal - habitDone);

  const showLoading = !today || (isLoading && !data);
  const showFullError = Boolean(today && isError && !data);

  const heroScheduled = habits ? habits.scheduled : pulse ? pulse.today.habitsScheduled : 0;
  const heroCompleted = habits ? habits.completed : pulse ? pulse.today.habitsCompleted : 0;
  const heroOpen = Math.max(0, heroScheduled - heroCompleted);
  const heroPercent = heroScheduled > 0 ? Math.round((heroCompleted / heroScheduled) * 100) : null;
  const heroRingCircumference = 2 * Math.PI * 62;
  const mobileRingRadius = 23;
  const mobileRingCircumference = 2 * Math.PI * mobileRingRadius;
  const mobileRingFraction = heroScheduled > 0 ? Math.min(1, heroCompleted / heroScheduled) : 0;

  return (
    <div className={styles.page}>
      <div className="grid grid-cols-1 gap-4 min-w-0 w-full max-w-full md:hidden">
        <header className="min-w-0 w-full max-w-full">
          <p className="text-xs font-medium text-muted-foreground">{mobileDateLabel}</p>
          <h1 className={cn(styles.mobileGreeting, "mt-0.5")}>
            {greeting ?? "Overview"}
          </h1>
        </header>

        {showLoading ? (
          <div aria-busy="true" aria-label="Loading overview" className="grid min-w-0 w-full max-w-full gap-3.5">
            <Skeleton aria-hidden="true" className="h-32 rounded-2xl" />
            <Skeleton aria-hidden="true" className="h-24 rounded-2xl" />
            <Skeleton aria-hidden="true" className="h-20 rounded-2xl" />
            <Skeleton aria-hidden="true" className="h-28 rounded-2xl" />
          </div>
        ) : showFullError ? (
          <Card className="min-w-0 w-full max-w-full overflow-hidden rounded-2xl border-border/70">
            <CardContent className="space-y-3 p-4">
              <p className="text-sm text-destructive" role="alert">Could not load this overview: {errorMessage(error)}</p>
              <Button variant="outline" className="min-h-11 rounded-xl" onClick={() => void refetch()}>Retry</Button>
            </CardContent>
          </Card>
        ) : (
          <>
            <p className="sr-only" role="status" aria-live="polite">{isFetching && data ? "Updating overview…" : ""}</p>

            <section
              aria-label="Today's habits"
              className="min-w-0 w-full max-w-full space-y-4 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
            >
              <div className="flex items-center gap-3.5">
                <div
                  className="relative size-14 shrink-0"
                  role="img"
                  aria-label={`Habits today: ${heroCompleted} of ${heroScheduled} complete`}
                >
                  <svg viewBox="0 0 56 56" className="size-14 -rotate-90" aria-hidden="true">
                    <circle
                      cx="28"
                      cy="28"
                      r={mobileRingRadius}
                      fill="none"
                      className={styles.mobileRingTrack}
                      strokeWidth="5"
                    />
                    {mobileRingFraction > 0 ? (
                      <circle
                        cx="28"
                        cy="28"
                        r={mobileRingRadius}
                        fill="none"
                        className={styles.mobileRingFill}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={`${mobileRingCircumference * mobileRingFraction} ${mobileRingCircumference}`}
                      />
                    ) : null}
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-[#1C1B18] tabular-nums dark:text-foreground">
                    {heroCompleted}/{heroScheduled}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-base leading-tight font-semibold">
                    {heroScheduled === 0
                      ? "No habits scheduled"
                      : `${heroCompleted} ${heroCompleted === 1 ? "habit" : "habits"} done`}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {heroOpen === 0 ? "All caught up for today" : `${heroOpen} still open today`}
                  </p>
                </div>
              </div>
              <Link
                href="/app/today"
                className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                Check in habits
              </Link>
              {today && dailyQuote ? (
                <p className="border-t border-border/70 pt-3 text-sm leading-relaxed">
                  <span className={styles.quoteText}>“{dailyQuote.text}”</span>{" "}
                  <span className={styles.quoteCredit}>
                    {dailyQuote.author} ·{" "}
                    <a href={dailyQuote.attributionUrl} target="_blank" rel="noreferrer" className={styles.inlineLink}>QuoteSlate</a>
                  </span>
                </p>
              ) : null}
            </section>

            {reading?.current ? (
              <Link
                href="/app/reading"
                className="flex min-w-0 w-full max-w-full items-center gap-3 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                <div className="h-16 w-11 shrink-0 overflow-hidden rounded-md bg-muted">
                  <BookArt
                    bookId={reading.current.id}
                    title={reading.current.title}
                    author={reading.current.author}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    CONTINUE READING
                  </p>
                  <p className="mt-1 line-clamp-2 text-base leading-snug font-semibold">
                    {reading.current.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    Page {reading.current.currentPage} of {reading.current.totalPages} · {reading.current.progressPercent ?? 0}%
                  </p>
                  <div
                    className="mt-2 h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={reading.current.progressPercent ?? 0}
                    aria-label={`${reading.current.title}: ${reading.current.progressPercent ?? 0}% read`}
                  >
                    <div
                      className="h-full rounded-full bg-[#F2C744]"
                      style={{ width: `${Math.max(0, Math.min(100, reading.current.progressPercent ?? 0))}%` }}
                    />
                  </div>
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ) : null}

            {topStreak ? (
              <section
                aria-label="Current streak"
                className="flex min-w-0 w-full max-w-full items-center justify-between gap-3 overflow-hidden rounded-2xl border border-border/70 bg-[#FBF8EF] px-4 py-3.5 dark:bg-card"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StreakFlame className="h-5 w-4 shrink-0" />
                    <span className="font-[var(--font-newsreader)] text-2xl leading-none font-semibold text-[#a15c07] tabular-nums dark:text-[#F2C744]">
                      {topStreak.currentStreakDays}
                    </span>
                    <span className="text-sm text-muted-foreground">days</span>
                  </div>
                  <p className="mt-1 truncate text-sm font-medium">{topStreak.name}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {pulse?.streaks.length ?? 0} active
                </span>
              </section>
            ) : null}

            {pulse ? (
              <dl className="grid min-w-0 w-full max-w-full grid-cols-2 gap-3">
                <PulseTile
                  className="min-w-0 w-full max-w-full overflow-hidden"
                  label="Tasks today"
                  value={`${pulse.today.tasksCompleted} done`}
                  sub={`${pulse.today.tasksDueOpen} open due${pulse.overdueTaskCount > 0 ? ` · ${pulse.overdueTaskCount} overdue` : ""}`}
                />
                <PulseTile
                  className="min-w-0 w-full max-w-full overflow-hidden"
                  label="Focus today"
                  value={fmtDuration(pulse.today.focusSeconds)}
                  sub={`${fmtDuration(pulse.last7Days.focusSeconds)} this week`}
                />
                <PulseTile
                  className="min-w-0 w-full max-w-full overflow-hidden"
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
                  className="min-w-0 w-full max-w-full overflow-hidden"
                  label="Reading this week"
                  value={`${pulse.last7Days.readingPages} ${pulse.last7Days.readingPages === 1 ? "page" : "pages"}`}
                  sub={`${pulse.last7Days.readingMinutes} min read`}
                />
              </dl>
            ) : null}

            <section
              aria-label="Today's schedule and deadlines"
              className="min-w-0 w-full max-w-full space-y-4 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
            >
              <SectionHeading title="Today's schedule & deadlines" />
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Today&apos;s schedule</h3>
                  <Link href={plannerDayHref(today)} className={cn(styles.inlineLink, "text-sm")}>
                    Open {today ? fmtShortDate(today) : "today"} in Planner
                  </Link>
                </div>
                {plannerUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Schedule unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : visibleSchedule.length === 0 ? (
                  <div className={styles.dashedBox}>
                    <p>No tasks or events scheduled. Your day is open.</p>
                  </div>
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
                  <div className={styles.allDayStrip}>
                    <span className="text-muted-foreground">
                      <span className="font-medium text-foreground">{allDayHabits.length}</span> all-day habit{allDayHabits.length === 1 ? "" : "s"} scheduled
                    </span>
                    <Link href="/app/today" className={styles.inlineLink}>Check in</Link>
                  </div>
                ) : null}
                {taskError ? <p className="text-sm text-destructive" role="alert">{taskError}</p> : null}
                {pendingTaskId ? <p className="text-sm text-muted-foreground" role="status">Saving…</p> : null}
              </div>
              <div className="min-w-0 space-y-3 border-t border-border/70 pt-4">
                <h3 className="text-sm font-semibold">Deadlines</h3>
                {tasksUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Tasks unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : overdue.length === 0 && dueToday.length === 0 ? (
                  <div className={styles.allClear}>
                    <span className={styles.allClearIcon} aria-hidden="true"><Check className="size-4" strokeWidth={3} /></span>
                    <div>
                      <p className={styles.allClearTitle}>All clear</p>
                      <p className={styles.allClearSub}>No overdue or due-today tasks.</p>
                    </div>
                  </div>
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
              </div>
            </section>
          </>
        )}
      </div>

      <div className="hidden min-w-0 md:grid md:gap-5">
      <section className={styles.hero} aria-labelledby="overview-greeting">
        <div className={styles.heroMain}>
          <p className={styles.heroEyebrow}>{dateLabel}</p>
          <h1 id="overview-greeting" className={styles.heroGreeting}>{greeting ?? "Overview"}</h1>
          <p className={styles.heroSub}>
            {showLoading
              ? "Loading your day…"
              : heroScheduled > 0
                ? `${heroCompleted} of ${heroScheduled} habits done today. ${Math.max(0, heroScheduled - heroCompleted)} ${heroScheduled - heroCompleted === 1 ? "is" : "are"} still open.`
                : "Nothing scheduled for today yet."}
          </p>
          <div className={styles.heroActions}>
            <Button asChild className="rounded-full">
              <Link href="/app/today">Check in habits</Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/app/tasks">Open Tasks</Link>
            </Button>
            <QuickAddMenu userId={userId} today={today} />
          </div>
          {today && dailyQuote ? (
            <p className={styles.heroQuote}>
              <span className={styles.quoteText}>“{dailyQuote.text}”</span>{" "}
              <span className={styles.quoteCredit}>
                {dailyQuote.author} ·{" "}
                <a href={dailyQuote.attributionUrl} target="_blank" rel="noreferrer" className={styles.inlineLink}>QuoteSlate</a>
              </span>
            </p>
          ) : null}
          <p className="sr-only" role="status" aria-live="polite">{showLoading ? "Loading overview…" : isFetching && data ? "Updating overview…" : ""}</p>
        </div>
        <div className={styles.heroRingWrap}>
          <div className={styles.heroRing} role="img" aria-label={`Habits today: ${heroCompleted} of ${heroScheduled} complete${heroPercent != null ? `, ${heroPercent}%` : ""}`}>
            <svg viewBox="0 0 140 140" className={styles.heroRingSvg} aria-hidden="true">
              <circle cx="70" cy="70" r="62" className={styles.heroRingTrack} />
              {heroPercent != null && heroPercent > 0 ? (
                <circle
                  cx="70"
                  cy="70"
                  r="62"
                  className={styles.heroRingFill}
                  strokeDasharray={`${Math.round((heroPercent / 100) * heroRingCircumference)} ${Math.round(heroRingCircumference)}`}
                />
              ) : null}
            </svg>
            <div className={styles.heroRingCenter} aria-hidden="true">
              {showLoading ? (
                <Skeleton className="size-20 rounded-full" />
              ) : (
                <>
                  <p className={styles.heroRingValue}>
                    {heroScheduled > 0 ? heroCompleted : "—"}
                    {heroScheduled > 0 ? <span className={styles.heroRingTotal}>/{heroScheduled}</span> : null}
                  </p>
                  <p className={styles.heroRingPercent}>{heroPercent != null ? `${heroPercent}% complete` : "Nothing scheduled"}</p>
                </>
              )}
            </div>
          </div>
          <p className={styles.heroRingCaption}>Habits today</p>
        </div>
      </section>

      {showLoading ? (
        <div aria-busy="true" aria-label="Loading overview" className="contents">
          <Skeleton aria-hidden="true" className="h-20 rounded-xl" />
          <div className={styles.rowMain} aria-hidden="true">
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
          <StatsTilesSkeleton count={4} />
          <div className={styles.rowLower} aria-hidden="true">
            <div className={styles.mainCol}>
              <Skeleton className="h-72 rounded-xl" />
              <Skeleton className="h-56 rounded-xl" />
            </div>
            <div className={styles.support}>
              <Skeleton className="h-44 rounded-xl" />
              <Skeleton className="h-52 rounded-xl" />
              <Skeleton className="h-44 rounded-xl" />
            </div>
          </div>
        </div>
      ) : showFullError ? (
        <Card style={{ gridColumn: "1 / -1" }}>
          <CardContent className="space-y-3 py-6">
            <p className="text-sm text-destructive" role="alert">Could not load this overview: {errorMessage(error)}</p>
            <Button variant="outline" onClick={() => void refetch()}>Retry</Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {pulseUnavailable ? (
            <section className={styles.needsStrip} aria-label="Needs attention">
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Today&apos;s summary unavailable right now.</p>
                <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
              </div>
            </section>
          ) : pulse && needsAttention ? (
            <section className={styles.needsStrip} aria-label="Needs attention">
              <p className={styles.needsLabel}>
                <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                Needs attention{missedYesterday.length > 0 ? " · Missed yesterday" : pulse.overdueTaskCount > 0 ? " · Overdue tasks" : ""}
              </p>
              <div className={styles.needsPills}>
                {missedYesterday.map((habit) => (
                  <Link
                    key={habit.habitId}
                    href={`/app/habits/${encodeURIComponent(habit.habitId)}`}
                    className={styles.needsPill}
                  >
                    {habit.name}
                  </Link>
                ))}
                {pulse.overdueTaskCount > 0 ? (
                  <Link href="/app/tasks" className={styles.needsPill}>
                    {pulse.overdueTaskCount} overdue task{pulse.overdueTaskCount === 1 ? "" : "s"}
                  </Link>
                ) : null}
              </div>
            </section>
          ) : null}

          <div className={styles.rowMain}>
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading title="Habit check-ins" meta="Today's scheduled habits." />
                <Link href="/app/today" className={styles.inlineLink}>Open Today <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
              </CardHeader>
              <CardContent className="space-y-4">
                {habitsUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Habits unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : habitTotal === 0 ? (
                  <p className="text-sm text-muted-foreground">No habits scheduled for today.</p>
                ) : (
                  <>
                    <div className={styles.checkinProgress}>
                      <div className={styles.habitBar} role="progressbar" aria-valuenow={habitDone} aria-valuemin={0} aria-valuemax={habitTotal} aria-label={`${habitDone} of ${habitTotal} habits complete`}>
                        <div className={styles.habitBarFill} style={{ width: `${Math.round((habitDone / habitTotal) * 100)}%` }} />
                      </div>
                      <p className={styles.checkinProgressText}>
                        {habitDone} of {habitTotal} complete · {habitOpen} still open
                      </p>
                    </div>
                    {habitDays.length > 0 ? (
                      <ul className={styles.habitTileGrid}>
                        {habitDays.slice(0, 8).map((day) => {
                          const label = habitStatusLabel(day.status);
                          const detail = day.scheduled > 1 ? `, ${day.completed} of ${day.scheduled} check-ins` : "";
                          return (
                            <li key={day.habitId} className="min-w-0">
                              <Link
                                href="/app/today"
                                className={cn(styles.habitTile, day.status === 1 && styles.habitTileDone)}
                                aria-label={`${day.name}: ${label}${detail}. Open today to check in.`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    styles.habitTileMark,
                                    day.status === 1 && styles.habitTileMarkDone,
                                    day.status === 0.5 && styles.habitTileMarkPartial,
                                    day.status === 0 && styles.habitTileMarkMissed,
                                  )}
                                >
                                  {day.status === 1 ? <Check className="size-4" strokeWidth={3} /> : null}
                                </span>
                                <span className={styles.habitTileName}>{day.name}</span>
                                <span
                                  className={cn(
                                    styles.habitTileStatus,
                                    day.status === 1 && styles.habitTileStatusDone,
                                    day.status === 0.5 && styles.habitTileStatusPartial,
                                    day.status === 0 && styles.habitTileStatusMissed,
                                  )}
                                >
                                  {label}
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                        {habitDays.length > 8 ? (
                          <li className="min-w-0">
                            <Link href="/app/today" className={styles.habitTileMore} aria-label={`Open today to see ${habitDays.length - 8} more habits`}>
                              +{habitDays.length - 8} more habits
                            </Link>
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </>
                )}
              </CardContent>
            </Card>

            <section className={styles.streakCard} aria-label="Current streaks">
              <StreakFlame className={styles.streakGhost} />
              <div className={styles.streakHeader}>
                <p className={styles.streakEyebrow}>
                  <StreakFlame className={styles.streakEyebrowFlame} /> Current streaks
                </p>
                {pulse && pulse.streaks.length > 0 ? (
                  <p className={styles.streakActiveCount}>{pulse.streaks.length} active</p>
                ) : null}
              </div>
              {pulseUnavailable ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Streaks unavailable right now.</p>
                  <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                </div>
              ) : topStreak ? (
                <>
                  <div className={styles.streakHero}>
                    <p className={styles.streakHeroValue}>
                      {topStreak.currentStreakDays}
                      <span className={styles.streakHeroUnit}>days</span>
                    </p>
                    <div className="min-w-0">
                      <Link href={`/app/habits/${encodeURIComponent(topStreak.habitId)}`} className={styles.streakHeroName}>
                        {topStreak.name}
                      </Link>
                      <p className={styles.streakHeroMeta}>Longest running streak</p>
                    </div>
                  </div>
                  {nextStreakMilestone ? (
                    <div className={styles.streakMilestone}>
                      <span className={styles.streakBar} aria-hidden="true">
                        <span
                          className={styles.streakBarFill}
                          style={{ width: `${Math.max(4, Math.min(100, Math.round((topStreak.currentStreakDays / nextStreakMilestone) * 100)))}%` }}
                        />
                      </span>
                      <p className={styles.streakMilestoneText}>
                        {nextStreakMilestone - topStreak.currentStreakDays}{" "}
                        {nextStreakMilestone - topStreak.currentStreakDays === 1 ? "day" : "days"} to a {nextStreakMilestone}-day streak
                      </p>
                    </div>
                  ) : null}
                  {streakRest.length > 0 ? (
                    <>
                      <p className={styles.streakAlsoLabel}>Also active</p>
                      <ul className={styles.streakList}>
                        {streakRest.map((streak) => (
                          <li key={streak.habitId}>
                            <Link href={`/app/habits/${encodeURIComponent(streak.habitId)}`} className={styles.streakRow} aria-label={`${streak.name}: ${streak.currentStreakDays} day streak`}>
                              <span className={styles.streakRowTop}>
                                <span className={styles.streakRowName}>{streak.name}</span>
                                <span className={styles.streakRowDays}>{streak.currentStreakDays}d</span>
                              </span>
                              <span className={styles.streakBar} aria-hidden="true">
                                <span
                                  className={styles.streakBarFill}
                                  style={{ width: `${Math.max(4, Math.round((streak.currentStreakDays / Math.max(1, topStreak.currentStreakDays)) * 100))}%` }}
                                />
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </>
              ) : (
                <p className={styles.streakEmpty}>No active streaks yet — complete a habit two days running to start one.</p>
              )}
            </section>
          </div>

          {pulse ? (
            <dl className={styles.statsRow}>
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
          ) : null}

          <div className={styles.rowLower}>
          <div className={styles.mainCol}>
            <Card>
              <div className={styles.schedDead}>
              <section aria-label="Today's schedule">
              <CardHeader>
                <div>
                  <SectionHeading title="Today's schedule" meta="Your schedule, in order." />
                  <Link href={plannerDayHref(today)} className={styles.inlineLink}>
                    Open {today ? fmtShortDate(today) : "today"} in Planner <ArrowUpRight className="inline size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {plannerUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Schedule unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : scheduleItems.length === 0 ? (
                  <div className={styles.dashedBox}>
                    <p>No tasks or events scheduled. Your day is open.</p>
                  </div>
                ) : visibleSchedule.length === 0 ? (
                  <div className={styles.dashedBox}>
                    <p>No tasks or events scheduled. Your day is open.</p>
                  </div>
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
                  <div className={styles.allDayStrip}>
                    <span className="text-muted-foreground">
                      <span className="font-medium text-foreground">{allDayHabits.length}</span> all-day habit{allDayHabits.length === 1 ? "" : "s"} scheduled
                    </span>
                    <Link href="/app/today" className={styles.inlineLink}>Check in</Link>
                  </div>
                ) : null}
                {taskError ? <p className="text-sm text-destructive" role="alert">{taskError}</p> : null}
                {pendingTaskId ? <p className="text-sm text-muted-foreground" role="status">Saving…</p> : null}
              </CardContent>
              </section>
              <section className={styles.deadlinesCol} aria-label="Deadlines">
              <CardHeader>
                <SectionHeading title="Deadlines" meta="Overdue and due today." />
              </CardHeader>
              <CardContent className="space-y-4">
                {tasksUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Tasks unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : overdue.length === 0 && dueToday.length === 0 ? (
                  <div className={styles.allClear}>
                    <span className={styles.allClearIcon} aria-hidden="true"><Check className="size-4" strokeWidth={3} /></span>
                    <div>
                      <p className={styles.allClearTitle}>All clear</p>
                      <p className={styles.allClearSub}>No overdue or due-today tasks.</p>
                    </div>
                  </div>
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
              </section>
              </div>
            </Card>

          <Card>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading title="Focus this week" meta="Recorded focus time over the last 7 days." />
                <div className={styles.focusWeekHead}>
                  <p className={styles.focusWeekTotal}>{fmtDuration(focusWeekTotal)}</p>
                  <Link href="/app/focus" className={styles.inlineLink}>Open Focus <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
                </div>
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
                          {day.seconds > 0 ? <span className={styles.focusBarValue} aria-hidden="true">{fmtDuration(day.seconds)}</span> : null}
                          <div
                            className={cn(day.seconds > 0 ? styles.focusBar : styles.focusBarZero, day.date === today && styles.focusBarToday)}
                            style={day.seconds > 0 ? { height: `${focusWeekMax > 0 ? Math.max(6, Math.round((day.seconds / focusWeekMax) * 100)) : 0}%` } : undefined}
                            aria-hidden="true"
                          />
                          <span className={cn(styles.focusDayLabel, day.date === today && styles.focusDayLabelToday)} aria-hidden="true">{day.date === today ? "Today" : fmtWeekday(day.date)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
          <aside className={styles.support} aria-label="Focus and context">
            <div data-workspace-tone="ink" className={styles.focusPanel}>
              {focusUnavailable ? (
                <>
                  <div className={styles.focusEyebrow}>Focus · Unavailable</div>
                  <p className={styles.focusBody}>Focus unavailable right now.</p>
                  <button type="button" className={styles.focusRetry} onClick={() => void refetch()}>Retry</button>
                </>
              ) : focus?.active ? (
                <>
                  <div className={styles.focusEyebrow}>Focus · {focus.active.status === "paused" ? "Paused" : "Running"}</div>
                  <p className={styles.focusTitle}>{focus.active.label || "Focus session"}</p>
                  <p className={styles.focusBody}>
                    {focus.active.linkedEntityType === "habit" ? "Linked to a habit" : focus.active.linkedEntityType ? `Linked to a ${focus.active.linkedEntityType}` : "No linked record."}
                  </p>
                  <div className={styles.focusActions}>
                    <Button asChild className="w-full rounded-full">
                      <Link href="/app/focus"><Play className="size-4" aria-hidden="true" />{focus.active.status === "paused" ? "Resume in Focus" : "Open Focus"}</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.focusEyebrow}>Focus · Ready</div>
                  <p className={styles.focusTitle}>Make room for one thing</p>
                  <p className={styles.focusBody}>Start a focus session when you want a protected block of time.</p>
                  <div className={styles.focusActions}>
                    <Button asChild className="w-full rounded-full">
                      <Link href="/app/focus"><Timer className="size-4" aria-hidden="true" />Open Focus</Link>
                    </Button>
                  </div>
                </>
              )}
            </div>

          <Card>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading title="Continue reading" meta="From your reading hub." />
                <Link href="/app/reading" className={styles.inlineLink}>Open <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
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
                          <div className={cn(styles.habitBarFill, styles.readBarFill)} style={{ width: `${reading.current.progressPercent}%` }} />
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
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                <SectionHeading title="Upcoming goals" meta="Active personal goals with recorded progress." />
              </CardHeader>
              <CardContent className="space-y-3">
                {goalsUnavailable ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Goals unavailable right now.</p>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
                  </div>
                ) : !goals || goals.active.length === 0 ? (
                  <div className={styles.dashedBoxCenter}>
                    <p>No active goals yet.</p>
                    <Link href="/app/goals" className={styles.inlineLink}>Set a goal <ArrowUpRight className="inline size-3.5" aria-hidden="true" /></Link>
                  </div>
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
          </div>

          <div className={styles.lower}>
            <Card style={{ gridColumn: "1 / -1" }}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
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
                  <Link href="/app/rewards" className={styles.inlineLink}>Open Rewards</Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
