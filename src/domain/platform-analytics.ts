/** Fixed vocabulary shared by the first-party collector and the aggregate report. */
export const SCREENS = [
  "landing",
  "login",
  "register",
  "onboarding",
  "workspace",
  "today",
  "grid",
  "habits",
  "analytics",
  "finance",
  "accountability",
  "circles",
  "discover",
  "settings",
  "privacy",
] as const;
export type Screen = (typeof SCREENS)[number];
export const VIEWPORTS = ["compact", "medium", "wide"] as const;
export const ACTIONS = [
  "onboarding_completed",
  "habit_created",
  "check_in_completed",
  "weekly_review_opened",
  "weekly_review_completed",
] as const;
export const EVENT_NAMES = ["screen_viewed", ...ACTIONS] as const;
export const FUNNEL_STEPS = [
  "Viewed landing page",
  "Then finished onboarding",
  "Then completed a check-in",
] as const;
export const FREQUENCY_LABELS = ["1 visit", "2–3 visits", "4–7 visits", "8+ visits"] as const;
export type Action = (typeof ACTIONS)[number];
export type UsageEvent =
  | { name: "screen_viewed"; screen: Screen; viewport: (typeof VIEWPORTS)[number] }
  | { name: "check_in_completed"; units?: number }
  | { name: Exclude<Action, "check_in_completed"> };
export const ACTION_LABELS: Record<Action, [string, string]> = {
  onboarding_completed: ["Onboarding completed", "Setup changed from incomplete to complete."],
  habit_created: [
    "Habit created",
    "A new habit was saved manually; starter sets and imports are excluded.",
  ],
  check_in_completed: [
    "Check-in completed",
    "Manual or timer check-ins newly marked complete. Offline changes count when synced.",
  ],
  weekly_review_opened: ["Weekly review opened", "A loaded weekly review came into view."],
  weekly_review_completed: [
    "Weekly review saved",
    "A non-empty synced weekly note was saved, including edits. Device-only journal saves are not counted.",
  ],
};

/** Never transmit a URL, query string, invite token, or unknown route. */
export function screenForPath(path: string): Screen | null {
  if (path === "/") return "landing";
  if (path === "/app") return "workspace";
  if (["/login", "/register", "/onboarding"].includes(path)) return path.slice(1) as Screen;
  const [, app, section] = path.split("/");
  return app === "app" && SCREENS.slice(5).includes(section as Screen) ? (section as Screen) : null;
}

export const DAY = 86_400_000;
export const HISTORY_DAYS = 120;
export const VISIT_GAP = 30 * 60_000;
export const RANGES = [7, 30, 90] as const;
export const CHOICE_COOKIE = "dm_usage_choice";
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export type UsageWindow = {
  days: (typeof RANGES)[number];
  start: number;
  end: number;
  lastDay: number;
  floor: number;
};

/** Half-open UTC calendar interval, clipped at the actual observation time. */
export function usageWindow(
  range?: string,
  through?: string,
  now = Date.now()
): UsageWindow | null {
  const days = RANGES.find((n) => String(n) === (range || "30"));
  const today = Math.floor(now / DAY) * DAY;
  const floor = today - (HISTORY_DAYS - 1) * DAY;
  const lastDay = through ? Date.parse(`${through}T00:00:00Z`) : today;
  if (
    !days ||
    !Number.isFinite(lastDay) ||
    (through && utcDay(lastDay) !== through) ||
    lastDay > today ||
    lastDay < floor
  )
    return null;
  return {
    days,
    start: lastDay - (days - 1) * DAY,
    end: Math.min(lastDay + DAY, now + 1),
    lastDay,
    floor,
  };
}
