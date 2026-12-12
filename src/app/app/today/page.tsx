"use client";

import { useRef, useState, type CSSProperties } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Grid3X3,
  Heart,
} from "lucide-react";
import { InAppReminders } from "@/components/today/in-app-reminders";
import { GridCheckInDialog } from "@/components/habits/grid-check-in-dialog";
import { CHECK_IN_STATUS_LABEL, gridDayAnchor, gridDayStatus } from "@/components/habits/grid-check-in";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { PageHeader } from "@/components/ui/page-header";
import { dedupeLogs, formatPercent, logKey } from "@/domain/calculations";
import { getDailyConquestAreas, getDailyConquestScore } from "@/domain/conquest";
import { DailyConquestPanel } from "@/components/conquest/daily-conquest";
import { DailyReflectionJournal } from "@/components/reflection/daily-reflection-journal";
import {
  addDays,
  localDateForInstant,
  scheduledOpportunitiesForRange,
  startOfWeekDate,
  summarizeOpportunities,
  weekdayOf,
} from "@/domain/schedule";
import type { Habit } from "@/domain/types";
import { getCategoryFallback, getImagesByCategory } from "@/lib/image-library";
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
  const opener = useRef<HTMLButtonElement>(null);
  const habitHeading = useRef<HTMLHeadingElement>(null);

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
  const allDoneForToday = !loading && !unavailable && total > 0 && earned === total;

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

  // The quote card is wide, so only rotate through landscape movement images.
  const thoughtImages = getImagesByCategory("movement").filter(
    (image) => image.width >= image.height
  );
  const thoughtImage =
    thoughtImages[Number(date.replaceAll("-", "")) % thoughtImages.length] ??
    getCategoryFallback("movement");

  const selectedLabel = new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  return (
    <div className={styles.page}>
      <HabitsSectionNav />
      <PageHeader
        eyebrow="Your practice"
        title={date === accountToday ? "Today" : selectedLabel}
        description={
          <>
            {selectedLabel} · Small steps count. Rest days count too.
          </>
        }
        actions={
          <>
            <div className={styles.dayNav}>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Previous day"
                onClick={() => setManualDate(addDays(date, -1))}
              >
                <ChevronLeft />
              </Button>
              <time className={styles.dayTime} dateTime={date}>
                {new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                })}
              </time>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next day"
                onClick={() => setManualDate(addDays(date, 1))}
              >
                <ChevronRight />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setManualDate(accountToday)}>
                Today
              </Button>
            </div>
            <Button asChild size="lg" className={styles.openGrid}>
              <WorkspaceLink href={gridHref}>
                <Grid3X3 aria-hidden="true" /> Open grid
              </WorkspaceLink>
            </Button>
          </>
        }
      />

      {/* The daily check-in surface — the primary object of this page. */}
      <section
        aria-label="Today's habits"
        className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgb(24_28_23/0.04)]"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5">
          <div>
            <span className={styles.eyebrow}>Your commitments</span>
            <p className={styles.progressCount}>
              {loading ? "…" : total ? `${earned} of ${total}` : "Nothing scheduled"}
              {total ? <small> opportunities complete</small> : null}
            </p>
          </div>
          <span className={styles.progressValue} aria-hidden="true">
            {formatPercent(progress)}
          </span>
        </div>
        <div className="px-5 pt-3">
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
        </div>
        <p className={styles.progressNote} style={{ padding: "0.5rem 1.25rem 0" }}>
          {unavailable
            ? "Schedule or check-ins unavailable for this date"
            : loading
            ? "Loading the schedule and check-ins…"
            : total
              ? `${earned} of ${total} scheduled opportunities complete`
              : "Nothing scheduled for this date"}
        </p>

        <h2 ref={habitHeading} tabIndex={-1} className="sr-only">Habits to check in</h2>
        {loading ? (
          <div className="p-5" role="status" aria-label="Loading today's habits">
            <RowsSkeleton rows={5} />
          </div>
        ) : unavailable ? (
          <div className="flex flex-col items-start gap-2 border-t border-border/70 px-5 py-5">
            <p className="text-sm text-destructive" role="alert">Schedule or check-ins could not be loaded for this date.</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : todayHabits.length === 0 ? (
          <div className="flex flex-col items-start gap-2 border-t border-border/70 px-5 py-5">
            <p className="text-sm text-muted-foreground">
              No habits are scheduled for this date.
            </p>
            <Button variant="outline" size="sm" asChild>
              <WorkspaceLink href="/app/habits">Manage habits</WorkspaceLink>
            </Button>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-border/70 border-t border-border/70">
            {todayHabits.map(({ habit, occurrences, status, completed }) => {
              const tone =
                status === 1
                  ? "text-[var(--color-complete)]"
                  : status === 0.5
                    ? "text-[var(--color-partial)]"
                    : status === 0
                      ? "text-[var(--color-missed)]"
                      : "text-muted-foreground";
              const statusText =
                occurrences.length > 1
                  ? `${completed} of ${occurrences.length} done`
                  : status == null
                    ? "Check in"
                    : CHECK_IN_STATUS_LABEL[status];
              return (
                <li key={habit.id}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={(event) => {
                      opener.current = event.currentTarget;
                      setCell({ habit, date });
                    }}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                  >
                    <span
                      className={styles.rowDot}
                      style={{ backgroundColor: habit.color }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm font-semibold", status === 1 && "text-muted-foreground")}>
                        {habit.name}
                      </span>
                      <span className="block text-xs capitalize text-muted-foreground">
                        {habit.category}
                      </span>
                    </span>
                    <span className={cn("shrink-0 text-sm font-medium tabular-nums", tone)}>
                      {statusText}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {allDoneForToday ? (
        <p className={styles.doneNote} role="status" style={{ marginTop: "1rem" }}>
          <Check className="size-4" aria-hidden="true" />
          Done for today. Nothing left to prove.
        </p>
      ) : (
        <div className={styles.gentleNote} style={{ marginTop: "1rem" }}>
          <Heart className="size-4" aria-hidden="true" />
          <span>
            Rest days count too. Missed one? Your progress stays — start with one small step.
          </span>
        </div>
      )}

      {!loading && !unavailable ? (
        <DailyConquestPanel areas={getDailyConquestAreas(conquest)} nextHabitOrder={habits.length} />
      ) : null}

      <section
        className={styles.thought}
        aria-label="A thought to begin"
        style={{ "--thought-image": `url("${thoughtImage.src}")` } as CSSProperties}
      >
        <div className={styles.thoughtCopy}>
          <span className={styles.eyebrow}>A THOUGHT TO BEGIN</span>
          <blockquote className={styles.quote}>
            “{dailyQuote.text}”
          </blockquote>
          <span className={styles.quoteCredit}>
            {dailyQuote.author} ·{" "}
            <a
              href={dailyQuote.attributionUrl}
              target="_blank"
              rel="noreferrer"
              title={dailyQuote.attribution}
              aria-label={dailyQuote.attribution}
            >
              QuoteSlate
            </a>
          </span>
          <button
            type="button"
            className={cn(styles.saveQuote, isQuoteSaved && styles.saveQuoteActive)}
            onClick={toggleSavedQuote}
            disabled={quoteId === null || toggleQuoteFavorite.isPending}
            aria-pressed={isQuoteSaved}
            title={isQuoteSaved ? "Remove from saved quotes" : "Save this quote"}
          >
            <Heart aria-hidden="true" />
            {isQuoteSaved ? "Saved" : "Save"}
          </button>
        </div>
      </section>

      {date === accountToday ? <div className={styles.reminders}><InAppReminders /></div> : null}

      <DailyReflectionJournal
        key={date}
        date={date}
        context={{ completed: earned, scheduled: total, conquestWon: conquest.won, conquestTotal: conquest.total }}
      />

      <section className={styles.miniCard} aria-label="This week" style={{ marginTop: "1.5rem" }}>
        <span className={styles.eyebrow}>THIS WEEK</span>
        <div className={styles.weekDots}>
          {week.map((item) => (
            <div key={item.day} className={styles.weekDay}>
              <span
                role="img"
                aria-label={item.label}
                className={cn(
                  styles.weekDot,
                  item.complete && styles.weekDone,
                  item.partial && styles.weekPartial,
                  item.rest && styles.weekRest,
                  item.today && styles.weekToday
                )}
              >
                {item.complete ? (
                  <Check className="size-3" aria-hidden="true" />
                ) : item.today ? (
                  <span className={styles.weekTodayDot} aria-hidden="true" />
                ) : null}
              </span>
              <small aria-hidden="true">{WEEKDAY_ABBREVIATIONS[weekdayOf(item.day)]}</small>
            </div>
          ))}
        </div>
        <small className={styles.weekCaption}>A rhythm, not a streak.</small>
      </section>

      <div className={styles.footerLinks}>
        <WorkspaceLink href={gridHref}>
          <CalendarDays className="size-3.5" /> Monthly grid
        </WorkspaceLink>
        <span>·</span>
        <WorkspaceLink href="/app/habits">Manage habits</WorkspaceLink>
      </div>

      <GridCheckInDialog
        userId={userId}
        selection={cell}
        logs={logs}
        schedules={schedules}
        exceptions={exceptions}
        opener={opener}
        fallbackFocus={habitHeading}
        onClose={() => setCell(null)}
      />
    </div>
  );
}
