export const CELEBRATION_EVENT = "daymark:celebrate-completion";

export interface CelebrationDetail {
  emoji?: string;
  label?: string;
}

/**
 * Fire-and-forget completion reward: the CelebrationHost (app layout) renders
 * the animated emoji burst; vibration happens here because callers are always
 * inside a user gesture (click/tap). Reduced-motion users get no vibration
 * and the CSS animation is effectively disabled by the global rule.
 */
export function celebrateCompletion(detail: CelebrationDetail = {}): void {
  try {
    window.dispatchEvent(new CustomEvent<CelebrationDetail>(CELEBRATION_EVENT, { detail }));
  } catch {
    // No window (SSR) — nothing to celebrate.
  }
  try {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduceMotion && "vibrate" in navigator) {
      navigator.vibrate([25, 40, 25]);
    }
  } catch {
    // Vibration unsupported/blocked — visual reward still plays.
  }
}
