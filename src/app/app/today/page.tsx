"use client";

import { useState, type CSSProperties } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Grid3X3,
  Heart,
  Sparkles,
  Sun,
} from "lucide-react";
import { InAppReminders } from "@/components/today/in-app-reminders";
import { TodayHabitCard } from "@/components/today/today-habit-card";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { dedupeLogs, formatPercent } from "@/domain/calculations";
import { getDailyConquestAreas, getDailyConquestScore } from "@/domain/conquest";
import { DailyConquestPanel } from "@/components/conquest/daily-conquest";
import { DailyReflectionJournal } from "@/components/reflection/daily-reflection-journal";
import {
  addDays,
  localDateForInstant,
  scheduledOpportunitiesForRange,
  scheduleVersionForDate,
  startOfWeekDate,
  weekdayOf,
} from "@/domain/schedule";
import type { HabitLog } from "@/domain/types";
import { getCategoryFallback, getImagesByCategory } from "@/lib/image-library";
import { useDailyQuote } from "@/lib/hooks/use-daily-quote";
import { useExternalClock } from "@/lib/hooks/use-external-clock";
import {
  useQuoteFavorites,
  useToggleQuoteFavorite,
} from "@/lib/hooks/use-quote-favorites";
import { pickFallbackQuote } from "@/lib/quotes/fallback";
import { quoteSeed } from "@/lib/quotes/seed";
import {
  useCreateException,
  useDeleteException,
  useDeleteLog,
  useHabits,
  useLogs,
  useUpsertLogs,
} from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import styles from "./today.module.css";

const WEEKDAY_ABBREVIATIONS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export default function TodayPage() {
  // The browser may already have workspace data when this route hydrates.
  // Keep that data and the local date out of the initial server snapshot.
  const now = useExternalClock(60_000);
  if (now !== null) return <TodaySchedule now={now} />;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Today</h1>
      <p className={styles.subtitle} role="status">Loading today&apos;s habits…</p>
    </div>
  );
}

function TodaySchedule({ now }: { now: number }) {
  const userId = useWorkspaceUserId();
  const { habits, schedules, exceptions, user, isLoading: bootstrapLoading, isError: bootstrapError } = useHabits(userId);
  const [manualDate, setManualDate] = useState<string | null>(null);

  // Account timezone decides which calendar day the list represents. Until
  // the profile loads, fall back to the browser's UTC calendar date.
  const accountToday = localDateForInstant(new Date(now), user?.timezone ?? "UTC", 0);
  const date = manualDate ?? accountToday;

  const month = date.slice(0, 7);
  const { logs, isLoading: monthLoading, isError: monthError } = useLogs(userId, month);
  const weekStart = startOfWeekDate(date, user?.weekStartsOn ?? 1);
  const weekEnd = addDays(weekStart, 6);
  const adjacentMonth = [weekStart.slice(0, 7), weekEnd.slice(0, 7)].find((item) => item !== month);
  const { logs: adjacentLogs, isLoading: adjacentLoading } = useLogs(
    userId,
    adjacentMonth ?? month,
    Boolean(adjacentMonth)
  );
  const upsertLogs = useUpsertLogs(userId);
  const deleteLog = useDeleteLog(userId);
  const createException = useCreateException(userId);
  const deleteException = useDeleteException(userId);

  const items = habits
    .filter((habit) => habit.isActive)
    .map((habit) => {
      // Expand per habit so versioned cadences stay isolated.
      const opportunities = scheduledOpportunitiesForRange(
        schedules,
        exceptions,
        date,
        date,
        habit.id
      );
      const exception = exceptions.find(
        (item) => item.habitId === habit.id && item.startDate <= date && date <= item.endDate
      );
      const habitLogs = logs.filter((log) => log.habitId === habit.id && log.date === date);
      const schedule = scheduleVersionForDate(
        schedules.filter((item) => item.habitId === habit.id),
        date
      );
      const completed = opportunities.filter((opportunity) =>
        habitLogs.some(
          (log) =>
            (log.occurrence ?? 1) === opportunity.occurrence && (log.status ?? 0) >= 1
        )
      ).length;

      return {
        habit,
        opportunities,
        exception,
        habitLogs,
        schedule,
        completed,
        done: opportunities.length > 0 && completed === opportunities.length,
      };
    });

  const due = items.filter((item) => item.opportunities.length > 0 && !item.done);
  const complete = items.filter((item) => item.opportunities.length > 0 && item.done);

  const total = items.reduce((sum, item) => sum + item.opportunities.length, 0);
  const earned = items.reduce((sum, item) => sum + item.completed, 0);
  const loading = bootstrapLoading || monthLoading;
  const unavailable = bootstrapError || monthError;
  const progress = total ? earned / total : 0;
  const allDoneForToday = due.length === 0 && complete.length > 0;

  // Week dots are derived from saved logs only; a rest day is never a miss.
  // A Monday–Sunday week can cross a month boundary, so the adjacent month's
  // logs are read from the same query cache the check-in controls write to.
  const weekLogs = adjacentMonth ? dedupeLogs([...logs, ...adjacentLogs]) : logs;
  const weekLoading = monthLoading || (adjacentMonth ? adjacentLoading : false);
  const activeHabits = habits.filter((habit) => habit.isActive);
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(weekStart, index);
    const potential = activeHabits.flatMap((habit) =>
      scheduledOpportunitiesForRange(schedules, [], day, day, habit.id)
    );
    const opportunities = activeHabits.flatMap((habit) =>
      scheduledOpportunitiesForRange(schedules, exceptions, day, day, habit.id)
    );
    const dayLogs = weekLogs.filter((log) => log.date === day);
    const completed = opportunities.filter((opportunity) =>
      dayLogs.some(
        (log) =>
          log.habitId === opportunity.habitId &&
          (log.occurrence ?? 1) === opportunity.occurrence &&
          (log.status ?? 0) >= 1
      )
    ).length;
    const logged = opportunities.filter((opportunity) =>
      dayLogs.some(
        (log) =>
          log.habitId === opportunity.habitId &&
          (log.occurrence ?? 1) === opportunity.occurrence &&
          (log.status ?? 0) > 0
      )
    ).length;
    // A rest day is a day that would have had opportunities but every one of
    // them is excused. A day with nothing scheduled at all is simply blank.
    const resting = potential.length > 0 && opportunities.length === 0;
    const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    const detail = weekLoading
      ? "Loading check-ins"
      : opportunities.length === 0
        ? resting
          ? "Planned break"
          : "Nothing scheduled"
        : completed === opportunities.length
          ? `${completed} of ${opportunities.length} opportunities complete`
          : logged > 0
            ? `Progress saved on ${logged} of ${opportunities.length} opportunities`
            : "Not logged yet";

    return {
      day,
      label: `${dayLabel} — ${detail}`,
      complete: !weekLoading && opportunities.length > 0 && completed === opportunities.length,
      partial: !weekLoading && logged > 0 && completed < opportunities.length,
      rest: !weekLoading && resting && opportunities.length === 0,
      today: day === date,
    };
  });

  const conquestLogs = adjacentMonth ? dedupeLogs([...logs, ...adjacentLogs]) : logs;
  const conquest = getDailyConquestScore({
    habits,
    logs: conquestLogs,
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

  const save = async (logsToSave: HabitLog[]): Promise<void> => {
    await upsertLogs.mutateAsync({ month, logs: logsToSave });
  };
  const undo = async (habitId: string, habitLogs: HabitLog[]): Promise<void> => {
    await Promise.all(
      habitLogs.map((log) =>
        deleteLog.mutateAsync({
          month,
          habitId,
          date: log.date,
          occurrence: log.occurrence ?? 1,
        })
      )
    );
  };

  const renderGroup = (
    title: string,
    description: string | undefined,
    group: typeof items
  ) =>
    group.length ? (
      <section className={styles.group} aria-label={title}>
        <div className={styles.groupHead}>
          <div>
            <h2 className={styles.groupTitle}>{title}</h2>
            {description ? (
              <p className={styles.groupDescription}>{description}</p>
            ) : null}
          </div>
        </div>
        <ul className={styles.habitList}>
          {group.map((item) => (
            <TodayHabitCard
              key={item.habit.id}
              habit={item.habit}
              date={date}
              opportunities={item.opportunities}
              logs={item.habitLogs}
              schedule={item.schedule}
              exception={item.exception}
              onSave={save}
              onUndo={() => undo(item.habit.id, item.habitLogs)}
              onSkip={async () => {
                await createException.mutateAsync({
                  habitId: item.habit.id,
                  startDate: date,
                  endDate: date,
                  kind: "skip",
                  reason: "Skipped from Today",
                });
              }}
              onUnskip={
                item.exception
                  ? async () => {
                      await deleteException.mutateAsync(item.exception!.id);
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}>YOUR PRACTICE</span>
          <h1 className={styles.title}>Today</h1>
          <p className={styles.subtitle}>Small steps count. Rest days count too.</p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.dayNav}>
            <Button
              variant="outline"
              size="icon"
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
              size="icon"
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
            <WorkspaceLink href="/app/grid">
              <Grid3X3 aria-hidden="true" /> Open grid
            </WorkspaceLink>
          </Button>
        </div>
      </div>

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
        <span className={styles.sunmark} aria-hidden="true">
          <Sun className="size-6" />
        </span>
      </section>

      <div className={styles.progress}>
        <div className={styles.progressMeta}>
          <span className={styles.eyebrow}>YOUR COMMITMENTS</span>
          <strong className={styles.progressCount}>
            {total} <small>scheduled opportunities</small>
          </strong>
        </div>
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
        <span className={styles.progressValue} aria-hidden="true">
          {formatPercent(progress)}
        </span>
        <p className={styles.progressNote}>
          {bootstrapError || monthError
            ? "Schedule or check-ins unavailable for this date"
            : bootstrapLoading || monthLoading
            ? "Loading the schedule and check-ins…"
            : total
              ? `${earned} of ${total} scheduled opportunities complete`
              : "No check-ins due on this date"}
        </p>
      </div>

      {allDoneForToday ? (
        <p className={styles.doneNote} role="status">
          <Check className="size-4" aria-hidden="true" />
          Done for today. Nothing left to prove.
        </p>
      ) : (
        <div className={styles.gentleNote}>
          <Heart className="size-4" aria-hidden="true" />
          <span>
            Rest days count too. Missed one? Your progress stays — start with one small step.
          </span>
        </div>
      )}

      {!loading && !unavailable ? (
        <DailyConquestPanel areas={getDailyConquestAreas(conquest)} nextHabitOrder={habits.length} />
      ) : null}

      {date === accountToday ? <div className={styles.reminders}><InAppReminders /></div> : null}

      {bootstrapError || monthError ? (
        <Card><CardContent role="status">This date could not be loaded. Reconnect to open dates not saved on this device.</CardContent></Card>
      ) : bootstrapLoading || monthLoading ? (
        <Card className="animate-pulse" role="status">
          <CardContent className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
            Loading today&apos;s habits…
          </CardContent>
        </Card>
      ) : (
        <>
          {renderGroup("Due today", undefined, due)}
          {renderGroup("Complete", "Already done. Nothing left to prove today.", complete)}
        </>
      )}

      <DailyReflectionJournal
        key={date}
        date={date}
        context={{ completed: earned, scheduled: total, conquestWon: conquest.won, conquestTotal: conquest.total }}
      />

      <div className={styles.bottomGrid}>
        <section className={styles.miniCard} aria-label="This week">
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
        <aside className={styles.quoteCard}>
          <Sparkles className="size-4" aria-hidden="true" />
          <span>Small actions, repeated with care.</span>
          <small>Keep your word. Keep your pace.</small>
        </aside>
      </div>

      <div className={styles.footerLinks}>
        <WorkspaceLink href="/app/grid">
          <CalendarDays className="size-3.5" /> Monthly grid
        </WorkspaceLink>
        <span>·</span>
        <WorkspaceLink href="/app/habits">Manage habits</WorkspaceLink>
      </div>
    </div>
  );
}
