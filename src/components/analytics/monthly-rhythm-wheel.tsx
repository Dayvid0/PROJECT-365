"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Card } from "@/components/ui/card";
import { formatPercent, toMonthString } from "@/domain/calculations";
import { buildRhythmWheel, type RhythmCellStatus } from "@/domain/rhythm";
import type {
  Habit,
  HabitLog,
  HabitSchedule,
  ScheduleException,
} from "@/domain/types";
import { cn } from "@/lib/utils";
import styles from "./monthly-rhythm-wheel.module.css";

const MAX_RINGS = 25;
const VIEWBOX = 480;
const CENTER = VIEWBOX / 2;
const OUTER_RADIUS = 182;
const RING_GAP = 2;
const MIN_BAND = 1.2;
const MAX_BAND = 12;
const INNER_FLOOR = 56;

function annularSectorPath(
  inner: number,
  outer: number,
  startAngle: number,
  endAngle: number
): string {
  const point = (radius: number, angle: number): readonly [number, number] => {
    const radians = (angle * Math.PI) / 180;
    return [
      CENTER + radius * Math.cos(radians),
      CENTER + radius * Math.sin(radians),
    ] as const;
  };
  const [x1, y1] = point(outer, startAngle);
  const [x2, y2] = point(outer, endAngle);
  const [x3, y3] = point(inner, endAngle);
  const [x4, y4] = point(inner, startAngle);
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outer} ${outer} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${inner} ${inner} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function cellClass(status: RhythmCellStatus): string {
  if (status === "complete") return cn(styles.cellComplete);
  if (status === "partial") return cn(styles.cellPartial);
  if (status === "missed") return cn(styles.cellMissed);
  if (status === "excused") return cn(styles.cellExcused);
  return cn(styles.cellOpen);
}

function formatMonth(month: string): string {
  return format(new Date(`${month}-01T12:00:00Z`), "MMMM yyyy");
}

const LEGEND: Array<{ status: RhythmCellStatus; label: string }> = [
  { status: "complete", label: "✔ Done" },
  { status: "partial", label: "◐ Partial" },
  { status: "missed", label: "✗ Missed" },
  { status: "excused", label: "⚠ Excused — not counted" },
  { status: "open", label: "Scheduled, not logged" },
];

export function MonthlyRhythmWheel({
  months,
  habits,
  logs,
  schedules,
  exceptions,
}: {
  months: string[];
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
}) {
  const [selectedMonth, setSelectedMonth] = useState(
    () => months[months.length - 1] ?? toMonthString(new Date())
  );

  const wheel = useMemo(
    () =>
      buildRhythmWheel({
        month: selectedMonth,
        habits,
        logs,
        schedules,
        exceptions,
      }),
    [selectedMonth, habits, logs, schedules, exceptions]
  );

  const visibleHabits = wheel.habits.slice(0, MAX_RINGS);
  const bandWidth = Math.max(
    MIN_BAND,
    Math.min(MAX_BAND, (OUTER_RADIUS - INNER_FLOOR - RING_GAP * (visibleHabits.length - 1)) / visibleHabits.length)
  );
  const anglePerDay = 360 / wheel.days.length;
  const wedgeGap = Math.min(1.1, anglePerDay * 0.22);
  const today = format(new Date(), "yyyy-MM-dd");

  return (
    <Card className={styles.card}>
      <div className={styles.header}>
        <div>
          <span className={styles.eyebrow}>MONTHLY PRACTICE · READ ONLY</span>
          <h2 className={styles.title}>The shape of the month</h2>
          <p className={styles.description}>
            Every wedge is a day and every ring is a habit. This view only reflects saved
            schedules, check-ins, and excused dates.
          </p>
        </div>
        <label className={styles.monthPicker}>
          <span>Month</span>
          <select
            value={selectedMonth}
            onChange={(event) => setSelectedMonth(event.target.value)}
            className={styles.select}
          >
            {months.map((month) => (
              <option key={month} value={month}>
                {formatMonth(month)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {wheel.habits.length === 0 ? (
        <p className={styles.empty}>
          No habits were scheduled or logged in {formatMonth(selectedMonth)}. Pick another month to
          review its rhythm.
        </p>
      ) : (
        <>
          <div className={styles.content}>
            <div className={styles.wheelWrap}>
              <svg
                viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
                className={styles.svg}
                role="img"
                aria-label={`${formatMonth(selectedMonth)} habit rhythm wheel. ${wheel.habits.length} tracked habits, monthly score ${formatPercent(wheel.rate)}.`}
              >
                <title>{formatMonth(selectedMonth)} habit rhythm wheel</title>
                <desc>
                  Each day is a wedge and each ring is a habit. Complete, partial, missed, and
                  open days come from saved check-ins. Excused days are shown but not counted.
                </desc>
                <circle cx={CENTER} cy={CENTER} r={INNER_FLOOR - 6} className={styles.centerDisc} />
                {visibleHabits.flatMap((habit, ringIndex) =>
                  habit.cells.map((cell, dayIndex) => {
                    if (!cell) return null;
                    const outer = OUTER_RADIUS - ringIndex * (bandWidth + RING_GAP);
                    const inner = outer - bandWidth;
                    const start = -90 + dayIndex * anglePerDay + wedgeGap;
                    const end = -90 + (dayIndex + 1) * anglePerDay - wedgeGap;
                    return (
                      <path
                        key={`${habit.id}-${cell.date}`}
                        d={annularSectorPath(inner, outer, start, end)}
                        className={cellClass(cell.status)}
                      />
                    );
                  })
                )}
                {wheel.days.map((day, index) => {
                  const angle = -90 + (index + 0.5) * anglePerDay;
                  const radians = (angle * Math.PI) / 180;
                  const radius = 208;
                  const date = `${selectedMonth}-${String(day).padStart(2, "0")}`;
                  return (
                    <text
                      key={day}
                      x={CENTER + radius * Math.cos(radians)}
                      y={CENTER + radius * Math.sin(radians)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={date === today ? styles.dayLabelToday : styles.dayLabel}
                    >
                      {day}
                    </text>
                  );
                })}
                <text x={CENTER} y={CENTER - 24} textAnchor="middle" dominantBaseline="central" className={styles.centerMonth}>
                  {format(new Date(`${selectedMonth}-01T12:00:00Z`), "MMM").toUpperCase()}
                </text>
                <text x={CENTER} y={CENTER} textAnchor="middle" dominantBaseline="central" className={styles.centerScore}>
                  {formatPercent(wheel.rate)}
                </text>
                <text x={CENTER} y={CENTER + 23} textAnchor="middle" dominantBaseline="central" className={styles.centerCaption}>RHYTHM</text>
              </svg>
            </div>

            <div className={styles.side}>
              <p className={styles.scoreLabel}>Average of tracked habit rates</p>
              <p className={styles.scoreValue}>{formatPercent(wheel.rate)}</p>

              <div className={styles.legend} aria-label="Rhythm wheel legend">
                {LEGEND.map((item) => (
                  <span key={item.status} className={styles.legendItem}>
                    <i className={`${styles.swatch} ${cellClass(item.status)}`} aria-hidden="true" />
                    {item.label}
                  </span>
                ))}
              </div>

              <ul className={styles.habitList} aria-label="Habit rings">
                {wheel.habits.map((habit) => (
                  <li key={habit.id} className={styles.habitRow}>
                    <span
                      className={styles.habitDot}
                      style={{ backgroundColor: habit.color }}
                      aria-hidden="true"
                    />
                    <span className={styles.habitName}>{habit.name}</span>
                    <span className={styles.habitRate}>{formatPercent(habit.rate)}</span>
                  </li>
                ))}
              </ul>
              {wheel.habits.length > visibleHabits.length ? (
                <p className={styles.cappedNote}>
                  Showing the first {MAX_RINGS} rings; every tracked habit remains listed.
                </p>
              ) : null}
            </div>
          </div>

          <p className={styles.footnote}>
            Excused days stay visible as ⚠ but are removed from the denominator. A pale wedge means
            the day was scheduled and has no log yet.
          </p>
        </>
      )}
    </Card>
  );
}
