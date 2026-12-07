"use client";

import { useId, useRef } from "react";
import { Activity, Landmark, Lightbulb, Sparkles, type LucideIcon } from "lucide-react";
import { HabitEditorDialog, useHabitEditor } from "@/components/habits/habit-editor-dialog";
import { DEFAULT_PILLAR_CATEGORY_MAP, type Area, type AreaId } from "@/domain/conquest";
import styles from "./daily-conquest.module.css";

const MAX_SEGMENTS = 12;

const ICONS: Record<AreaId, LucideIcon> = {
  physical: Activity,
  mental: Lightbulb,
  financial: Landmark,
  spiritual: Sparkles,
};

const STATUS_LABEL = {
  empty: "No habits scheduled",
  complete: "Complete",
  progress: "Progress recorded",
  notStarted: "Not started",
};

function getStatus(done: number, total: number) {
  if (total === 0) return "empty";
  if (done >= total) return "complete";
  return done > 0 ? "progress" : "notStarted";
}

function Segments({ done, total }: { done: number; total: number }) {
  return (
    <div className={styles.segments} aria-hidden="true">
      {total === 0 ? (
        <span className={styles.segment} data-fill="empty" />
      ) : total > MAX_SEGMENTS ? (
        <span className={styles.segment}>
          <span className={styles.barFill} style={{ width: `${(done / total) * 100}%` }} />
        </span>
      ) : (
        Array.from({ length: total }, (_, index) => (
          <span key={index} className={styles.segment} data-fill={index < done ? "done" : undefined} />
        ))
      )}
    </div>
  );
}

function AreaColumn({
  area,
  onAddHabit,
}: {
  area: Area;
  onAddHabit: (id: AreaId, trigger: HTMLButtonElement) => void;
}) {
  const { id, name, description, habitsDone, habitsTotal } = area;
  const Icon = ICONS[id];
  const status = getStatus(habitsDone, habitsTotal);
  const percent = habitsTotal ? Math.round((habitsDone / habitsTotal) * 100) : null;

  return (
    <li className={styles.column} data-area={id} data-status={status}>
      <div className={styles.columnTop}>
        <span className={styles.chip} aria-hidden="true"><Icon size={22} strokeWidth={1.8} /></span>
        <div>
          <h3 className={styles.area}>{name}</h3>
          <p className={styles.status}>{STATUS_LABEL[status]}</p>
        </div>
      </div>

      <p className={styles.percent}>
        {percent === null ? <span aria-hidden="true">—</span> : <>{percent}<small>%</small></>}
      </p>
      <Segments done={habitsDone} total={habitsTotal} />
      <p className={styles.count}>{status === "empty" ? "Nothing yet" : `${habitsDone} of ${habitsTotal} done`}</p>
      <p className={styles.description}>{description}</p>

      {status === "empty" ? (
        <div className={styles.footer}>
          <button
            type="button"
            className={styles.add}
            aria-haspopup="dialog"
            aria-label={`+ Add a habit in ${name}`}
            onClick={(event) => onAddHabit(id, event.currentTarget)}
          >
            + Add a habit
          </button>
        </div>
      ) : habitsDone > 0 ? (
        <div className={styles.footer}><span className={styles.win}>WIN</span></div>
      ) : null}
    </li>
  );
}

export function DailyConquestPanel({ areas, nextHabitOrder }: { areas: Area[]; nextHabitOrder: number }) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const editor = useHabitEditor();
  const wins = areas.filter((area) => area.habitsDone > 0).length;
  const subtitle = wins === areas.length
    ? "Every area has progress today."
    : `${wins} of ${areas.length} areas have progress. The rest are still available.`;

  function openAddHabit(id: AreaId, trigger: HTMLButtonElement) {
    editor.openCreate(trigger, DEFAULT_PILLAR_CATEGORY_MAP[id][0]);
  }

  return (
    <div className={styles.container}>
      <section className={styles.panel} aria-labelledby={titleId}>
        <header className={styles.head}>
          <p className={styles.eyebrow}>DAILY CONQUEST</p>
          <h2 id={titleId} ref={title} tabIndex={-1} className={styles.title}>
            <span>Four areas,</span>{" "}<span>one day.</span>
          </h2>
          <p className={styles.subtitle}>{subtitle}</p>
          <p className={styles.score}>
            <span className="sr-only">{wins} of {areas.length} wins today</span>
            <span className={styles.scoreValue} aria-hidden="true">{wins}</span>
            <span className={styles.scoreTotal} aria-hidden="true">/{areas.length}</span>
            <span className={styles.scoreLabel} aria-hidden="true">WINS TODAY</span>
          </p>
        </header>

        <ul className={styles.columns} role="list">
          {areas.map((area) => <AreaColumn key={area.id} area={area} onAddHabit={openAddHabit} />)}
        </ul>
      </section>
      <HabitEditorDialog {...editor.dialogProps} nextOrder={nextHabitOrder} fallbackFocus={title} />
    </div>
  );
}
