"use client";

import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { Flame } from "lucide-react";
import {
  getConquestStreak,
  getDailyConquestScoresForRange,
  type DailyConquestScore,
} from "@/domain/conquest";
import type { Habit, HabitLog, HabitSchedule, ScheduleException } from "@/domain/types";
import { cn } from "@/lib/utils";
import styles from "./conquest-history.module.css";

function dayState(score: DailyConquestScore, today: string): "future" | "empty" | "conquered" | "partial" | "missed" {
  if (score.date > today) return "future";
  const hasScheduled = score.pillars.some((p) => !p.isEmpty);
  if (!hasScheduled) return "empty";
  if (score.isConquered) return "conquered";
  if (score.won > 0) return "partial";
  return "missed";
}

export function ConquestHistory({
  habits,
  logs,
  schedules,
  exceptions,
  endDate,
  days = 28,
}: {
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  endDate: string;
  days?: number;
}) {
  const startDate = useMemo(() => {
    const d = parseISO(`${endDate}T00:00:00`);
    d.setDate(d.getDate() - (days - 1));
    return format(d, "yyyy-MM-dd");
  }, [endDate, days]);

  const scores = useMemo(
    () => getDailyConquestScoresForRange({ habits, logs, schedules, exceptions, startDate, endDate }),
    [habits, logs, schedules, exceptions, startDate, endDate]
  );
  const streak = useMemo(
    () => getConquestStreak({ habits, logs, schedules, exceptions, endDate, lookbackDays: 365 }),
    [habits, logs, schedules, exceptions, endDate]
  );

  const [selectedDate, setSelectedDate] = useState(endDate);
  const selected = scores.find((s) => s.date === selectedDate) ?? scores[scores.length - 1];

  return (
    <section className={styles.panel} aria-label="Daily Conquest history">
      <div className={styles.head}>
        <div>
          <span className={styles.eyebrow}>CONSISTENCY</span>
          <h2 className={styles.title}>Daily Conquest streak</h2>
          <p className={styles.subtitle}>A conquered day means every scheduled pillar got some attention.</p>
        </div>
        <div className={styles.streakBadge}>
          <Flame className={styles.flame} aria-hidden="true" />
          <div>
            <p className={styles.streakValue}>{streak.current} <span className={styles.streakUnit}>day{streak.current === 1 ? "" : "s"}</span></p>
            <p className={styles.streakMeta}>Best {streak.best} · {streak.totalConquered} conquered</p>
          </div>
        </div>
      </div>

      <div className={styles.grid} role="list" aria-label="Last 28 days">
        {scores.map((score) => {
          const state = dayState(score, endDate);
          const label = format(parseISO(`${score.date}T00:00:00`), "EEE, MMM d");
          return (
            <button
              key={score.date}
              type="button"
              className={cn(styles.day, selectedDate === score.date && styles.daySelected)}
              data-state={state}
              aria-pressed={selectedDate === score.date}
              aria-label={`${label}: ${state === "conquered" ? "conquered" : state === "partial" ? `${score.won} of 4 wins` : state === "missed" ? "missed" : state === "empty" ? "no scheduled pillars" : "future"}`}
              onClick={() => setSelectedDate(score.date)}
            >
              <span className={styles.dayDot} aria-hidden="true" />
              <span className={styles.dayNum}>{format(parseISO(`${score.date}T00:00:00`), "d")}</span>
            </button>
          );
        })}
      </div>
      <div className={styles.legend} aria-label="Legend">
        <span><i className={styles.legendDot} data-state="conquered" />Conquered</span>
        <span><i className={styles.legendDot} data-state="partial" />Partial</span>
        <span><i className={styles.legendDot} data-state="missed" />Missed</span>
        <span><i className={styles.legendDot} data-state="empty" />No schedule</span>
      </div>

      {selected ? (
        <div className={styles.detail} aria-label={`Details for ${selected.date}`}>
          <div className={styles.detailHead}>
            <p className={styles.detailDate}>{format(parseISO(`${selected.date}T00:00:00`), "EEEE, MMMM d")}</p>
            <p className={styles.detailScore}>{selected.won}/{selected.total} wins</p>
          </div>
          <div className={styles.detailPillars}>
            {selected.pillars.map((pillar) => (
              <div key={pillar.pillar} className={styles.detailPillar} data-won={pillar.hasProgress ? "true" : "false"}>
                <span className={styles.detailPillarName}>{pillar.label}</span>
                <span className={styles.detailPillarStatus}>
                  {pillar.isEmpty ? "No schedule" : pillar.isComplete ? "Complete" : pillar.hasProgress ? `${pillar.summary.completed}/${pillar.summary.scheduled} done` : "No progress"}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
