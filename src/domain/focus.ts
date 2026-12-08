export const FOCUS_STATUSES = ["running", "paused", "completed", "cancelled"] as const;
export type FocusStatus = (typeof FOCUS_STATUSES)[number];
export const FOCUS_KINDS = ["focus", "break"] as const;
export type FocusKind = (typeof FOCUS_KINDS)[number];
export const FOCUS_LINK_TYPES = ["task", "habit", "goal"] as const;
export type FocusLinkType = (typeof FOCUS_LINK_TYPES)[number];

export interface FocusSession {
  id: string;
  userId: string;
  status: FocusStatus;
  kind: FocusKind;
  label: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  linkedEntityType: FocusLinkType | null;
  linkedEntityId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FocusSummary {
  todaySeconds: number;
  weekSeconds: number;
  completedToday: number;
  completedThisWeek: number;
}

/** Compute elapsed seconds for a session at `now`. Duration is accumulated seconds plus running segment. */
export function elapsedFocusSeconds(session: Pick<FocusSession, "status" | "startedAt" | "durationSeconds">, now: Date): number {
  if (session.status !== "running") return Math.max(0, session.durationSeconds);
  const started = new Date(session.startedAt).getTime();
  const extra = Math.max(0, Math.floor((now.getTime() - started) / 1000));
  return Math.max(0, session.durationSeconds) + extra;
}

/** Focus-work time semantics: count focus sessions (not breaks) that were not cancelled.
 * Running/paused contribute elapsed/persisted duration; completed contributes persisted duration.
 */
export function isCountedFocusWorkSession(session: Pick<FocusSession, "kind" | "status">): boolean {
  return session.kind === "focus" && session.status !== "cancelled";
}

export function focusWorkSeconds(session: Pick<FocusSession, "kind" | "status" | "startedAt" | "durationSeconds">, now: Date): number {
  if (!isCountedFocusWorkSession(session)) return 0;
  return elapsedFocusSeconds(session, now);
}
