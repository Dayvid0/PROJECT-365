"use client";

import { useCallback, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Play,
} from "lucide-react";
import { InAppReminders } from "@/components/today/in-app-reminders";
import { GridCheckInDialog } from "@/components/habits/grid-check-in-dialog";
import { CHECK_IN_STATUS_LABEL, gridDayAnchor, gridDayStatus } from "@/components/habits/grid-check-in";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { dedupeLogs, logKey } from "@/domain/calculations";
import { DEFAULT_PILLAR_CATEGORY_MAP, getDailyConquestScore } from "@/domain/conquest";
import { HabitEditorDialog, useHabitEditor } from "@/components/habits/habit-editor-dialog";
import { StreakFlame } from "@/components/brand/streak-flame";
import { useOverview } from "@/lib/hooks/use-overview";
import {
  addDays,
  localDateForInstant,
  scheduledOpportunitiesForRange,
  startOfWeekDate,
  summarizeOpportunities,
  weekdayOf,
} from "@/domain/schedule";
import type { Habit } from "@/domain/types";
import { useDailyQuote } from "@/lib/hooks/use-daily-quote";
import { useExternalClock } from "@/lib/hooks/use-external-clock";
import {
  useQuoteFavorites,
  useToggleQuoteFavorite,
} from "@/lib/hooks/use-quote-favorites";
import { pickFallbackQuote } from "@/lib/quotes/fallback";
import { quoteSeed } from "@/lib/quotes/seed";
import { useHabits, useLogs } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import { HabitsSectionNav } from "@/components/habits/habits-section-nav";
import styles from "./today.module.css";

const WEEKDAY_ABBREVIATIONS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export default function TodayPage() {
  // The browser may already have workspace data when this route hydrates.
  // Keep that data and the local date out of the initial server snapshot.
  const now = useExternalClock(60_000);
  if (now !== null) return <TodaySchedule now={now} />;

  return (
    <div className={styles.page}>
      <HabitsSectionNav />
      <h1 className={styles.title}>Today</h1>
      <p className={styles.subtitle} role="status">Loading today&apos;s overview…</p>
    </div>
  );
}

function TodaySchedule({ now }: { now: number }) {
  const userId = useWorkspaceUserId();
  const { habits, schedules, exceptions, user, isLoading: bootstrapLoading, isError: bootstrapError, refetch } = useHabits(userId);
  const [manualDate, setManualDate] = useState<string | null>(null);
  const [cell, setCell] = useState<{ habit: Habit; date: string } | null>(null);
  const [showDone, setShowDone] = useState(false);
  const editor = useHabitEditor();
  const opener = useRef<HTMLButtonElement>(null);
  const habitHeading = useRef<HTMLHeadingElement>(null);
  // Desktop and mobile headings are both mounted (one hidden by CSS). Keep the
  // fallback focus ref on whichever heading is actually visible.
  const setHeadingRef = useCallback((node: HTMLHeadingElement | null) => {
    if (node && node.offsetParent !== null) habitHeading.current = node;
  }, []);

  // Account timezone decides which calendar day the overview represents. Until
  // the profile loads, fall back to the browser's UTC calendar date.
  const accountToday = localDateForInstant(new Date(now), user?.timezone ?? "UTC", 0);
  const date = manualDate ?? accountToday;
  const gridHref = `/app/grid#${gridDayAnchor(date)}`;

  const month = date.slice(0, 7);
  const { logs, isLoading: monthLoading, isError: monthError } = useLogs(userId, month);
  const weekStart = startOfWeekDate(date, user?.weekStartsOn ?? 1);
  const weekEnd = addDays(weekStart, 6);
  const adjacentMonth = [weekStart.slice(0, 7), weekEnd.slice(0, 7)].find((item) => item !== month);
  const { logs: adjacentLogs, isLoading: adjacentLoading, isError: adjacentError } = useLogs(
    userId,
    adjacentMonth ?? month,
    Boolean(adjacentMonth)
  );

  const activeIds = new Set(habits.filter((habit) => habit.isActive).map(({ id }) => id));
  const activeSchedules = schedules.filter(({ habitId }) => activeIds.has(habitId));
  const due = scheduledOpportunitiesForRange(activeSchedules, exceptions, date, date);
  const { scheduled: total, completed: earned } = summarizeOpportunities(logs, due);
  const loading = bootstrapLoading || monthLoading;
  const unavailable = bootstrapError || monthError;
  const progress = total ? earned / total : 0;

  // Build the per-habit check-in list for the selected day, keeping the real
  // schedule (occurrences, partials, misses) behind the existing grid dialog.
  const habitById = new Map(habits.map((habit) => [habit.id, habit]));
  const dueByHabit = new Map<string, number[]>();
  for (const opportunity of due) {
    const list = dueByHabit.get(opportunity.habitId) ?? [];
    list.push(opportunity.occurrence);
    dueByHabit.set(opportunity.habitId, list);
  }
  const todayHabits = [...dueByHabit.entries()]
    .map(([habitId, occurrences]) => {
      const habit = habitById.get(habitId);
      if (!habit) return null;
      const habitLogs = logs.filter((log) => log.habitId === habitId && log.date === date);
      const status = gridDayStatus(occurrences, habitLogs);
      const completed = occurrences.filter(
        (occurrence) => habitLogs.find((log) => (log.occurrence ?? 1) === occurrence)?.status === 1
      ).length;
      return { habit, occurrences, status, completed };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  // Week dots are derived from saved logs only; a rest day is never a miss.
  // A Monday–Sunday week can cross a month boundary, so the adjacent month's
  // logs are read from the same query cache the check-in controls write to.
  const weekLogs = adjacentMonth ? dedupeLogs([...logs, ...adjacentLogs]) : logs;
  const weekLoading = bootstrapLoading || monthLoading || (Boolean(adjacentMonth) && adjacentLoading);
  const weekUnavailable = bootstrapError || monthError || (Boolean(adjacentMonth) && adjacentError);
  const weekLogsByKey = new Map(weekLogs.map((log) => [logKey(log), log]));
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(weekStart, index);
    const potential = scheduledOpportunitiesForRange(activeSchedules, [], day, day);
    const opportunities = scheduledOpportunitiesForRange(activeSchedules, exceptions, day, day);
    const statuses = opportunities.map((opportunity) => weekLogsByKey.get(logKey(opportunity))?.status);
    const completed = statuses.filter((status) => status === 1).length;
    const logged = statuses.filter((status) => status === 1 || status === 0.5).length;
    // A rest day is a day that would have had opportunities but every one of
    // them is excused. A day with nothing scheduled at all is simply blank.
    const resting = potential.length > 0 && opportunities.length === 0;
    const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    const detail = weekUnavailable
      ? "Check-ins unavailable"
      : weekLoading
      ? "Loading check-ins"
      : opportunities.length === 0
        ? resting
          ? "Planned break"
          : "Nothing scheduled"
        : completed === opportunities.length
          ? `${completed} of ${opportunities.length} opportunities complete`
          : logged > 0
            ? `Progress saved on ${logged} of ${opportunities.length} opportunities`
            : statuses.includes(0) ? "Miss recorded" : "Not logged yet";

    return {
      day,
      label: `${dayLabel} — ${detail}`,
      complete: !weekLoading && !weekUnavailable && opportunities.length > 0 && completed === opportunities.length,
      partial: !weekLoading && !weekUnavailable && logged > 0 && completed < opportunities.length,
      rest: !weekLoading && !weekUnavailable && resting,
      today: day === date,
    };
  });

  const conquest = getDailyConquestScore({
    habits,
    logs: weekLogs,
    schedules,
    exceptions,
    date,
  });

  // Overview pulse/focus sections feed the focus tile, streak spotlight and
  // badges, and the flat This week strip (mock, 2026-12-12).
  const overviewQuery = useOverview(userId, date);
  const ovSection = <T,>(value: T | { unavailable: true } | undefined): T | null =>
    value && typeof value === "object" && "unavailable" in (value as Record<string, unknown>) ? null : (value as T | undefined) ?? null;
  const ovPulse = ovSection(overviewQuery.data?.pulse);
  const ovFocus = ovSection(overviewQuery.data?.focus);
  const streakByHabit = new Map((ovPulse?.streaks ?? []).map((s) => [s.habitId, s.currentStreakDays]));
  const pendingHabits = todayHabits
    .filter((item) => item.status !== 1)
    .sort((a, b) => (streakByHabit.get(b.habit.id) ?? 0) - (streakByHabit.get(a.habit.id) ?? 0));
  const doneHabits = todayHabits.filter((item) => item.status === 1);
  const spotlight =
    date === accountToday
      ? pendingHabits
          .map((item) => ({ habit: item.habit, days: streakByHabit.get(item.habit.id) ?? 0 }))
          .find((entry) => entry.days > 0) ?? null
      : null;
  const statusTextFor = (occurrences: number[], status: ReturnType<typeof gridDayStatus>, completed: number) =>
    occurrences.length > 1
      ? `${completed} of ${occurrences.length} done`
      : status == null
        ? "Check in"
        : CHECK_IN_STATUS_LABEL[status];
  const weekDelta = ovPulse && ovPulse.last7Days.habitRatePercent != null && ovPulse.last7Days.previousHabitRatePercent != null
    ? ovPulse.last7Days.habitRatePercent - ovPulse.last7Days.previousHabitRatePercent
    : null;
  const weekDeltaText =
    weekDelta === null ? "—" : weekDelta > 0 ? `up ${weekDelta} pts vs prior week` : weekDelta < 0 ? `down ${-weekDelta} pts vs prior week` : "same as prior week";

  const seed = quoteSeed(userId);
  const dailyQuoteQuery = useDailyQuote({
    date,
    surface: "today",
    seed,
  });
  const dailyQuote =
    dailyQuoteQuery.data ??
    pickFallbackQuote({ date, surface: "today", seed });

  const quoteFavorites = useQuoteFavorites(userId, typeof dailyQuote.id === "number");
  const toggleQuoteFavorite = useToggleQuoteFavorite(userId);
  const quoteId = typeof dailyQuote.id === "number" ? dailyQuote.id : null;
  const isQuoteSaved =
    quoteId !== null &&
    Boolean(quoteFavorites.data?.quotes.some((quote) => quote.id === quoteId));

  const toggleSavedQuote = () => {
    if (quoteId === null) return;
    toggleQuoteFavorite.mutate({
      quoteId,
      saved: isQuoteSaved,
    });
  };

  const selectedLabel = new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  return (
    <div className={styles.page}>
      <div className="hidden min-w-0 w-full max-w-full md:grid md:gap-7">
      <HabitsSectionNav />

      <header className={styles.todayHead}>
        <div>
          <h1 ref={setHeadingRef} tabIndex={-1} className={styles.title}>
            {date === accountToday ? "Today" : selectedLabel}
          </h1>
          <p className={styles.subtitle}>
            {date === accountToday ? selectedLabel : "Small steps count. Rest days count too."}
          </p>
        </div>
        <div className={styles.headNav}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous day"
            onClick={() => setManualDate(addDays(date, -1))}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next day"
            disabled={date >= accountToday}
            onClick={() => { if (date < accountToday) setManualDate(addDays(date, 1)); }}
          >
            <ChevronRight />
          </Button>
          {date !== accountToday ? (
            <Button variant="ghost" size="sm" onClick={() => setManualDate(accountToday)}>
              Today
            </Button>
          ) : null}
          <WorkspaceLink href={gridHref} className={styles.gridLink}>
            Open grid
          </WorkspaceLink>
        </div>
      </header>

      {/* Four areas — flat columns (mock). */}
      {!loading && !unavailable ? (
        <section aria-labelledby="today-conquest-title" className={styles.conquest}>
          <div className={styles.listHead}>
            <h2 id="today-conquest-title" className={styles.listTitle}>Four areas, one day</h2>
            <span className={styles.listHeadNote}>{conquest.won}/4 wins today</span>
          </div>
          <div className={styles.conquestGrid}>
            {conquest.pillars.map((pillar) => {
              const earnedPct = pillar.summary.scheduled > 0
                ? Math.round(((pillar.summary.completed + pillar.summary.partial * 0.5) / pillar.summary.scheduled) * 100)
                : null;
              return (
                <div key={pillar.pillar} className={styles.conquestCol}>
                  <p className={styles.conquestLabel}>{pillar.label}</p>
                  <p className={styles.conquestPct}>
                    {earnedPct === null ? "—" : <>{earnedPct}<small>%</small></>}
                  </p>
                  <div
                    className={styles.conquestBar}
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={earnedPct ?? 0}
                    aria-label={`${pillar.label}: ${earnedPct === null ? "no habits scheduled" : `${earnedPct}% complete`}`}
                  >
                    <div className={styles.conquestBarFill} style={{ width: `${earnedPct ?? 0}%` }} />
                  </div>
                  {pillar.isEmpty ? (
                    <>
                      <p className={styles.conquestSub}>No habits scheduled</p>
                      <button
                        type="button"
                        className={styles.addHabitLink}
                        aria-label={`Add a ${pillar.label} habit`}
                        onClick={(event) => editor.openCreate(event.currentTarget, DEFAULT_PILLAR_CATEGORY_MAP[pillar.pillar][0])}
                      >
                        + Add a {pillar.label} habit
                      </button>
                    </>
                  ) : (
                    <p className={styles.conquestSub}>
                      {pillar.habitsDone} of {pillar.habitsTotal} done
                      {pillar.hasProgress ? <> · <span className={styles.winTag}>Win</span></> : null}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}


      {/* Focus tile — pinned at the top (owner, 2026-12-12). */}
      {ovFocus?.active ? (
        <section className={styles.focusTile} aria-label="Current focus session">
          <span className={styles.focusTileEyebrow}>
            Focus · {ovFocus.active.status === "paused" ? "Paused" : "Running"}
          </span>
          <div className={styles.focusTileMain}>
            <div className="min-w-0">
              <p className={styles.focusTileTitle}>{ovFocus.active.label || "Focus session"}</p>
              <p className={styles.focusTileSub}>
                {ovFocus.active.linkedEntityType === "habit"
                  ? "Linked to a habit"
                  : ovFocus.active.linkedEntityType
                    ? `Linked to a ${ovFocus.active.linkedEntityType}`
                    : "No linked record."}
              </p>
            </div>
            <Button asChild className="shrink-0 rounded-full">
              <WorkspaceLink href="/app/focus">
                <Play className="size-4" aria-hidden="true" />
                {ovFocus.active.status === "paused" ? "Resume in Focus" : "Open Focus"}
              </WorkspaceLink>
            </Button>
          </div>
        </section>
      ) : ovFocus ? (
        <section className={styles.focusTile} aria-label="Focus">
          <div className={styles.focusTileMain}>
            <div className="min-w-0">
              <p className={styles.focusTileTitle}>Focus</p>
              <p className={styles.focusTileSub}>Start a session when you want a protected block of time.</p>
            </div>
            <WorkspaceLink href="/app/focus" className={styles.textLink}>
              Open Focus →
            </WorkspaceLink>
          </div>
        </section>
      ) : null}

      {/* Commitments — flat, no card (mock). */}
      <section aria-label="Today's habits">
        <span className={styles.eyebrow}>Your commitments</span>
        <p className={styles.bigCount}>
          {loading ? "…" : total ? earned : "0"}
          <span className={styles.bigCountRest}>
            {total ? ` of ${total} opportunities complete` : unavailable ? "" : " opportunities complete"}
          </span>
        </p>
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-label="Daily completion progress"
        >
          <div className={styles.progressFill} style={{ width: `${progress * 100}%` }} />
        </div>
        <p className={styles.progressNote}>
          {unavailable
            ? "Schedule or check-ins unavailable for this date"
            : loading
              ? "Loading the schedule and check-ins…"
              : total
                ? `${Math.round(progress * 100)}% · ${Math.max(0, total - earned)} still open`
                : "Nothing scheduled for this date"}
        </p>

        {loading ? (
          <div className="pt-4" role="status" aria-label="Loading today's habits">
            <RowsSkeleton rows={5} />
          </div>
        ) : unavailable ? (
          <div className="flex flex-col items-start gap-2 pt-4">
            <p className="text-sm text-destructive" role="alert">Schedule or check-ins could not be loaded for this date.</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : todayHabits.length === 0 ? (
          <div className="flex flex-col items-start gap-2 pt-4">
            <p className="text-sm text-muted-foreground">No habits are scheduled for this date.</p>
            <Button variant="outline" size="sm" asChild>
              <WorkspaceLink href="/app/habits">Manage habits</WorkspaceLink>
            </Button>
          </div>
        ) : (
          <>
            {spotlight ? (
              <div className={styles.spotlight}>
                <StreakFlame className={styles.spotlightFlame} />
                <div className="min-w-0 flex-1">
                  <p className={styles.spotlightName}>{spotlight.habit.name}</p>
                  <p className={styles.spotlightSub}>Keeps your {spotlight.days}-day streak going.</p>
                </div>
                <Button
                  className="shrink-0 rounded-full"
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setCell({ habit: spotlight.habit, date });
                  }}
                >
                  Check in
                </Button>
              </div>
            ) : null}

            <div className={styles.listHead}>
              <h2 className={styles.listTitle}>To check in · {pendingHabits.length}</h2>
              <span className={styles.listHeadNote}>Streaks first</span>
            </div>
            <ul className={styles.checkList}>
              {pendingHabits.map(({ habit, occurrences, status, completed }) => {
                const streakDays = streakByHabit.get(habit.id);
                return (
                  <li key={habit.id}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`${habit.name}: ${statusTextFor(occurrences, status, completed)}${streakDays ? `, ${streakDays} day streak` : ""}`}
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        setCell({ habit, date });
                      }}
                      className={styles.checkRow}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          styles.checkCircle,
                          status === 0.5 && styles.checkCirclePartial,
                          status === 0 && styles.checkCircleMissed,
                        )}
                      />
                      <span className={styles.checkName}>{habit.name}</span>
                      {streakDays ? (
                        <span className={styles.streakBadge}>
                          <StreakFlame className={styles.streakBadgeFlame} />
                          {streakDays}d
                        </span>
                      ) : status === 0.5 ? (
                        <span className={cn(styles.rowStatus, styles.rowStatusPartial)}>Partial</span>
                      ) : status === 0 ? (
                        <span className={cn(styles.rowStatus, styles.rowStatusMissed)}>Missed</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>

            {doneHabits.length > 0 ? (
              <>
                <div className={styles.listHead}>
                  <h2 className={styles.listTitle}>Done · {doneHabits.length}</h2>
                  <button
                    type="button"
                    className={styles.showToggle}
                    aria-expanded={showDone}
                    onClick={() => setShowDone((value) => !value)}
                  >
                    {showDone ? "Hide" : "Show"} <span aria-hidden="true">{showDone ? "▴" : "▾"}</span>
                  </button>
                </div>
                {showDone ? (
                  <ul className={styles.checkList}>
                    {doneHabits.map(({ habit, occurrences, completed }) => (
                      <li key={habit.id}>
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          aria-label={`${habit.name}: Done${occurrences.length > 1 ? `, ${completed} of ${occurrences.length} check-ins` : ""}`}
                          onClick={(event) => {
                            opener.current = event.currentTarget;
                            setCell({ habit, date });
                          }}
                          className={styles.checkRow}
                        >
                          <span aria-hidden="true" className={cn(styles.checkCircle, styles.checkCircleDone)}>
                            <Check className="size-3.5" strokeWidth={3} />
                          </span>
                          <span className={cn(styles.checkName, styles.checkNameDone)}>{habit.name}</span>
                          <span className={styles.rowStatus}>Complete</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </section>

      {/* Daily reflection — compact link row into the journal (mock). */}
      <section className={styles.reflectionRow} aria-label="Daily reflection">
        <div className="min-w-0">
          <h2 className={styles.reflectionTitle}>Daily reflection</h2>
          <p className={styles.reflectionSub}>Check in with your day. Six optional prompts, private to you.</p>
        </div>
        <WorkspaceLink href="/app/journal" className={styles.textLink}>
          Open journal →
        </WorkspaceLink>
      </section>

      {/* This week strip (mock). */}
      {ovPulse ? (
        <section aria-label="This week" className={styles.thisWeek}>
          <span className={styles.eyebrow}>This week</span>
          <p className={styles.weekPct}>
            {ovPulse.last7Days.habitRatePercent != null ? `${ovPulse.last7Days.habitRatePercent}%` : "—"}
            <span className={styles.weekPctSub}>
              {ovPulse.last7Days.habitsScheduled > 0
                ? `${ovPulse.last7Days.habitsCompleted} of ${ovPulse.last7Days.habitsScheduled} completed · ${weekDeltaText}`
                : "No habits scheduled this week"}
            </span>
          </p>
          <div className={styles.weekLetters} aria-hidden="true">
            {week.map((item) => (
              <span key={item.day} className={cn(styles.weekLetter, item.today && styles.weekLetterToday)}>
                {WEEKDAY_ABBREVIATIONS[weekdayOf(item.day)]}
              </span>
            ))}
          </div>
          <p className="sr-only">{week.map((item) => item.label).join(". ")}</p>
          <WorkspaceLink href={gridHref} className={styles.textLink}>
            Monthly grid →
          </WorkspaceLink>
        </section>
      ) : null}

      {/* Quote — flat (mock). */}
      <section aria-label="A thought to begin" className={styles.quoteBlock}>
        <blockquote className={styles.quoteFlat}>“{dailyQuote.text}”</blockquote>
        <p className={styles.quoteCreditFlat}>
          {dailyQuote.author} ·{" "}
          <a href={dailyQuote.attributionUrl} target="_blank" rel="noreferrer" title={dailyQuote.attribution} aria-label={dailyQuote.attribution}>
            QuoteSlate
          </a>
          <button
            type="button"
            className={cn(styles.saveQuoteFlat, isQuoteSaved && styles.saveQuoteActiveFlat)}
            onClick={toggleSavedQuote}
            disabled={quoteId === null || toggleQuoteFavorite.isPending}
            aria-pressed={isQuoteSaved}
            title={isQuoteSaved ? "Remove from saved quotes" : "Save this quote"}
          >
            <Heart aria-hidden="true" />
            {isQuoteSaved ? "Saved" : "Save"}
          </button>
        </p>
      </section>

      {date === accountToday ? (
        <div className={styles.reminders}>
          <InAppReminders />
        </div>
      ) : null}
      </div>

      {/* Mobile (<768px) 360px-first stack */}
      <div className="grid min-w-0 w-full max-w-full gap-4 md:hidden">
        <HabitsSectionNav />

        <header className="flex min-w-0 w-full max-w-full items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 ref={setHeadingRef} tabIndex={-1} className="font-serif text-[1.875rem] leading-tight font-medium tracking-tight">
              {date === accountToday ? "Today" : selectedLabel}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {date === accountToday ? selectedLabel : "Small steps count. Rest days count too."}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Previous day"
              onClick={() => setManualDate(addDays(date, -1))}
              className="flex size-11 items-center justify-center rounded-full border border-border/70 bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next day"
              disabled={date >= accountToday}
              onClick={() => { if (date < accountToday) setManualDate(addDays(date, 1)); }}
              className="flex size-11 items-center justify-center rounded-full border border-border/70 bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-card"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
            {date !== accountToday ? (
              <button
                type="button"
                onClick={() => setManualDate(accountToday)}
                className="min-h-11 rounded-full px-3 text-sm font-semibold text-[var(--label-accent)]"
              >
                Today
              </button>
            ) : null}
          </div>
        </header>

        <section aria-label="Today's progress" className="min-w-0 w-full max-w-full space-y-2">
          <p className="font-serif text-[2.5rem] leading-none font-medium tabular-nums">
            {loading ? "…" : total ? earned : "0"}
            <span className="ml-2 font-sans text-sm font-normal text-muted-foreground">
              {total ? `of ${total} opportunities complete` : unavailable ? "" : "opportunities complete"}
            </span>
          </p>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label="Daily completion progress"
          >
            <div className="h-full rounded-full bg-[#F2C744] transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">
            {unavailable
              ? "Schedule or check-ins unavailable for this date"
              : loading
                ? "Loading the schedule and check-ins…"
                : total
                  ? `${Math.round(progress * 100)}% · ${Math.max(0, total - earned)} still open`
                  : "Nothing scheduled for this date"}
          </p>
        </section>

        {loading ? (
          <div role="status" aria-label="Loading today's habits">
            <RowsSkeleton rows={5} />
          </div>
        ) : unavailable ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-destructive" role="alert">Schedule or check-ins could not be loaded for this date.</p>
            <Button variant="outline" className="min-h-11 rounded-xl" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : todayHabits.length === 0 ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">No habits are scheduled for this date.</p>
            <Button variant="outline" className="min-h-11 rounded-xl" asChild>
              <WorkspaceLink href="/app/habits">Manage habits</WorkspaceLink>
            </Button>
          </div>
        ) : (
          <>
            {spotlight ? (
              <section
                aria-label="Next up"
                className="flex min-w-0 w-full max-w-full items-center gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#FBF3DE] dark:bg-[#F2C744]/10">
                  <StreakFlame className="h-6 w-auto" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-[var(--label-accent)] uppercase">Next up</p>
                  <p className="mt-0.5 truncate text-base font-semibold">{spotlight.habit.name}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">Keeps your {spotlight.days}-day streak going</p>
                </div>
                <button
                  type="button"
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setCell({ habit: spotlight.habit, date });
                  }}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
                >
                  Check in
                </button>
              </section>
            ) : null}

            <div className="flex min-w-0 w-full max-w-full items-baseline justify-between gap-2">
              <h2 className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                To check in · {pendingHabits.length}
              </h2>
              <span className="shrink-0 text-xs text-muted-foreground">Streaks first</span>
            </div>

            <ul className="min-w-0 w-full max-w-full space-y-2">
              {pendingHabits.map(({ habit, occurrences, status, completed }) => {
                const streakDays = streakByHabit.get(habit.id);
                return (
                  <li key={habit.id} className="min-w-0 w-full max-w-full">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`${habit.name}: ${statusTextFor(occurrences, status, completed)}${streakDays ? `, ${streakDays} day streak` : ""}`}
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        setCell({ habit, date });
                      }}
                      className="flex min-h-16 w-full min-w-0 max-w-full items-center gap-3 rounded-2xl border border-border/70 bg-card px-3 py-3 text-left shadow-sm transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-11 shrink-0 items-center justify-center rounded-full border-2",
                          status === 0.5
                            ? "border-[var(--label-accent)] bg-[linear-gradient(90deg,var(--label-accent)_50%,transparent_50%)]"
                            : status === 0
                              ? "border-destructive"
                              : "border-[var(--ws-control-outline)]",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-base font-medium">{habit.name}</span>
                      {streakDays ? (
                        <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-[var(--label-accent)] tabular-nums">
                          <StreakFlame className="h-4 w-auto" />
                          {streakDays}d
                        </span>
                      ) : status === 0.5 ? (
                        <span className="shrink-0 text-xs font-semibold text-[var(--label-accent)]">Partial</span>
                      ) : status === 0 ? (
                        <span className="shrink-0 text-xs font-semibold text-destructive">Missed</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>

            {doneHabits.length > 0 ? (
              <div className="min-w-0 w-full max-w-full">
                <button
                  type="button"
                  aria-expanded={showDone}
                  onClick={() => setShowDone((value) => !value)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
                >
                  <span className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    Done · {doneHabits.length}
                  </span>
                  <span className="text-xs text-muted-foreground">{showDone ? "Hide ▴" : "Show ▾"}</span>
                </button>
                {showDone ? (
                  <ul className="min-w-0 w-full max-w-full space-y-2">
                    {doneHabits.map(({ habit, occurrences, completed }) => (
                      <li key={habit.id} className="min-w-0 w-full max-w-full">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          aria-label={`${habit.name}: Done${occurrences.length > 1 ? `, ${completed} of ${occurrences.length} check-ins` : ""}`}
                          onClick={(event) => {
                            opener.current = event.currentTarget;
                            setCell({ habit, date });
                          }}
                          className="flex min-h-16 w-full min-w-0 max-w-full items-center gap-3 rounded-2xl border border-border/70 bg-card px-3 py-3 text-left shadow-sm transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
                        >
                          <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--label-accent)] text-[var(--primary-foreground)]">
                            <Check className="size-5" strokeWidth={3} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-base font-medium text-muted-foreground">{habit.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">Complete</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      <GridCheckInDialog
        userId={userId}
        today={accountToday}
        selection={cell}
        logs={logs}
        schedules={schedules}
        exceptions={exceptions}
        opener={opener}
        fallbackFocus={habitHeading}
        onClose={() => setCell(null)}
      />
      <HabitEditorDialog {...editor.dialogProps} nextOrder={habits.length} fallbackFocus={habitHeading} />
    </div>
  );
}
