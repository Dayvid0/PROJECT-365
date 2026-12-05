"use client";

import { Brain, Dumbbell, Landmark, Sparkles } from "lucide-react";
import type { DailyConquestScore, ConquestPillar } from "@/domain/conquest";
import { cn } from "@/lib/utils";
import styles from "./daily-conquest.module.css";

const ICONS: Record<ConquestPillar, typeof Dumbbell> = {
  physical: Dumbbell,
  mental: Brain,
  financial: Landmark,
  spiritual: Sparkles,
};

function statusLabel(pillar: DailyConquestScore["pillars"][number]): string {
  if (pillar.isEmpty) return "No habits scheduled";
  if (pillar.isComplete) return "Complete";
  if (pillar.hasProgress) return "Progress recorded";
  return "Waiting for you";
}

export function DailyConquestPanel({
  score,
  compact = false,
  streak,
}: {
  score: DailyConquestScore;
  compact?: boolean;
  streak?: { current: number; best: number; totalConquered: number };
}) {
  const message =
    score.won === score.total
      ? "All four areas got some attention today."
      : score.won > 0
        ? `${score.won} of ${score.total} areas have progress. The rest are still available.`
        : "A small start in any area counts.";

  return (
    <section className={cn(styles.panel, compact && styles.compact)} aria-label="Daily Conquest">
      <div className={styles.head}>
        <div>
          <span className={styles.eyebrow}>DAILY CONQUEST</span>
          <h2 className={styles.title}>Four areas, one day</h2>
          <p className={styles.subtitle}>{message}</p>
        </div>
        <div className={styles.score} aria-label={`${score.won} of ${score.total} wins`}>
          <span className={styles.scoreValue}>
            {score.won}
            <span className={styles.scoreTotal}>/{score.total}</span>
          </span>
          <span className={styles.scoreLabel}>wins today</span>
          {streak ? <span className={styles.streakLabel}>{streak.current} day conquest streak</span> : null}
        </div>
      </div>

      <div className={styles.grid}>
        {score.pillars.map((pillar) => {
          const Icon = ICONS[pillar.pillar];
          const pct = Math.round(pillar.summary.completionRate * 100);
          return (
            <article
              key={pillar.pillar}
              className={styles.card}
              data-pillar={pillar.pillar}
              data-won={pillar.hasProgress ? "true" : "false"}
              data-empty={pillar.isEmpty ? "true" : "false"}
            >
              <div className={styles.cardTop}>
                <div className={styles.iconWrap} data-pillar={pillar.pillar}>
                  <Icon className={styles.icon} aria-hidden="true" />
                </div>
                <div className={styles.cardMeta}>
                  <p className={styles.cardLabel}>{pillar.label}</p>
                  <p className={styles.cardStatus}>{statusLabel(pillar)}</p>
                </div>
                <div className={styles.ring} aria-hidden="true">
                  <svg viewBox="0 0 36 36" className={styles.ringSvg}>
                    <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="2.5" className={styles.ringTrack} />
                    <circle
                      cx="18"
                      cy="18"
                      r="15.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray={`${pct * 0.974} 100`}
                      transform="rotate(-90 18 18)"
                      className={styles.ringFill}
                    />
                  </svg>
                  <span className={styles.ringText}>{pillar.isEmpty ? "—" : `${pct}%`}</span>
                </div>
              </div>
              {!compact ? <p className={styles.cardDescription}>{pillar.description}</p> : null}
              <div className={styles.cardFoot}>
                <span className={styles.cardCount}>
                  {pillar.isEmpty
                    ? "Add a habit"
                    : `${pillar.summary.completed}/${pillar.summary.scheduled} done`}
                </span>
                {pillar.hasProgress ? <span className={styles.winBadge}>Win</span> : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
