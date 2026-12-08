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
import { gridDayAnchor } from "@/components/habits/grid-check-in";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { Button } from "@/components/ui/button";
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
  const { habits, schedules, exceptions, user, isLoading: bootstrapLoading, isError: bootstrapError } = useHabits(userId);
  const [manualDate, setManualDate] = useState<string | null>(null);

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

  return (
    <div className={styles.page}>
      <HabitsSectionNav />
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
            <WorkspaceLink href={gridHref}>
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
          {unavailable
            ? "Schedule or check-ins unavailable for this date"
            : loading
            ? "Loading the schedule and check-ins…"
            : total
              ? `${earned} of ${total} scheduled opportunities complete`
              : "Nothing scheduled for this date"}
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
        <WorkspaceLink href={gridHref}>
          <CalendarDays className="size-3.5" /> Monthly grid
        </WorkspaceLink>
        <span>·</span>
        <WorkspaceLink href="/app/habits">Manage habits</WorkspaceLink>
      </div>
    </div>
  );
}
