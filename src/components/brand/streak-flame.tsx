import styles from "./streak-flame.module.css";

/**
 * Proper flame mark for streaks (owner, 2026-12-12): gradient outer/inner
 * flames with a gentle flicker (collapses under prefers-reduced-motion via
 * the global rule) instead of a generic outline icon.
 */
export function StreakFlame({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 72" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="ethos-flame-outer" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#d33d34" />
          <stop offset="55%" stopColor="#ee7b21" />
          <stop offset="100%" stopColor="#f2c744" />
        </linearGradient>
        <linearGradient id="ethos-flame-inner" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#f2c744" />
          <stop offset="100%" stopColor="#ffe08a" />
        </linearGradient>
      </defs>
      <path
        className={styles.flameOuter}
        fill="url(#ethos-flame-outer)"
        d="M32 3c3 11 20 23 20 41a20 20 0 1 1-40 0c0-12 6-18 10-24 1 6 4 9 7 10-2-10-1-20 3-27z"
      />
      <path
        className={styles.flameInner}
        fill="url(#ethos-flame-inner)"
        d="M32 34c3 7 9 11 9 18a9.5 9.5 0 1 1-19 0c0-7 6-11 10-18z"
      />
    </svg>
  );
}
