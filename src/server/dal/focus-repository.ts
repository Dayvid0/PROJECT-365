import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import { elapsedFocusSeconds, isCountedFocusWorkSession, type FocusSession, type FocusSummary } from "@/domain/focus";
import { localDateForInstant, scheduleVersionForDate, scheduledOpportunitiesForRange } from "@/domain/schedule";
import { db } from "@/server/db";
import { focusSessions, goals, habits, tasks, type FocusSessionRow } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";
import { workspaceRepository } from "./workspace-repository";

function toSession(r: FocusSessionRow): FocusSession {
  return {
    id: r.id,
    userId: r.userId,
    status: r.status,
    kind: r.kind,
    label: r.label ?? null,
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt ? r.endedAt.toISOString() : null,
    durationSeconds: r.durationSeconds ?? 0,
    targetMinutes: r.targetMinutes ?? null,
    linkedEntityType: r.linkedEntityType ?? null,
    linkedEntityId: r.linkedEntityId ?? null,
    note: r.note ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

let focusSchemaPromise: Promise<void> | null = null;

/**
 * Migration 0027 adds `focus_sessions.target_minutes`, but a deploy can reach
 * the app before the migration workflow runs. Self-heal on first use,
 * mirroring ensurePreferencesSchema (additive, idempotent).
 */
async function ensureFocusSchema(): Promise<void> {
  if (focusSchemaPromise) return focusSchemaPromise;
  focusSchemaPromise = (async () => {
    try {
      await db.run(sql.raw("ALTER TABLE `focus_sessions` ADD COLUMN `target_minutes` integer"));
    } catch (error) {
      // libsql buries the SQLite message in the cause chain (same walk as
      // ensurePreferencesSchema in workspace-repository).
      const parts: string[] = [];
      let current: unknown = error;
      while (current) {
        parts.push(current instanceof Error ? current.message : String(current));
        current = (current as { cause?: unknown } | null)?.cause;
      }
      if (!/duplicate column/i.test(parts.join(" "))) throw error;
    }
  })();
  try {
    await focusSchemaPromise;
  } catch (error) {
    focusSchemaPromise = null;
    throw error;
  }
}

async function assertLinkOwned(userId: string, type: "task" | "habit" | "goal", id: string): Promise<void> {
  const table = type === "task" ? tasks : type === "habit" ? habits : goals;
  const idCol = type === "task" ? tasks.id : type === "habit" ? habits.id : goals.id;
  const userCol = type === "task" ? tasks.userId : type === "habit" ? habits.userId : goals.userId;
  const [row] = await db.select({ id: idCol }).from(table).where(and(eq(userCol, userId), eq(idCol, id))).limit(1);
  if (!row) throw new ValidationError("Linked record was not found in your workspace.");
}

/**
 * When a completed focus session is linked to a habit, log the day's check-in
 * for the first not-yet-done occurrence. A timer habit is logged only once the
 * session reaches its target duration (same fields the Grid timer writes:
 * value seconds, source "timer"); a check-in habit is marked done directly.
 * Count habits and tasks/goals are never auto-completed.
 */
async function syncLinkedHabitCheckIn(userId: string, session: FocusSession, now: Date): Promise<void> {
  if (session.kind !== "focus" || session.linkedEntityType !== "habit" || !session.linkedEntityId) return;
  const durationSeconds = session.durationSeconds;
  if (durationSeconds <= 0) return;
  const [habitsList, schedules, exceptions] = await Promise.all([
    workspaceRepository.listHabits(userId),
    workspaceRepository.listSchedules(userId),
    workspaceRepository.listExceptions(userId),
  ]);
  const habit = habitsList.find((candidate) => candidate.id === session.linkedEntityId);
  if (!habit || (habit.kind !== "timer" && habit.kind !== "check_in")) return;
  const profile = await workspaceRepository.getProfile(userId).catch(() => null);
  const habitSchedules = schedules.filter((schedule) => schedule.habitId === habit.id);
  const provisionalDate = localDateForInstant(now, profile?.timezone ?? "UTC", 0);
  const schedule = scheduleVersionForDate(habitSchedules, provisionalDate);
  if (habit.kind === "timer") {
    const target = schedule?.targetDurationSeconds ?? habit.targetDurationSeconds;
    if (!target || durationSeconds < target) return;
  }
  // Match the Grid/Today calendar date: the account timezone's local day.
  const date = localDateForInstant(now, profile?.timezone ?? schedule?.timezone ?? "UTC", 0);
  const opportunities = scheduledOpportunitiesForRange(schedules, exceptions, date, date, habit.id);
  if (habit.kind === "timer" && !opportunities.length) return;
  const logs = await workspaceRepository.listLogs(userId, date.slice(0, 7));
  const byOccurrence = new Map(
    logs.filter((log) => log.habitId === habit.id && log.date === date).map((log) => [log.occurrence ?? 1, log.status]),
  );
  const candidateOccurrences = opportunities.length ? opportunities.map((opportunity) => opportunity.occurrence) : [1];
  const occurrence = candidateOccurrences.find((occ) => byOccurrence.get(occ) !== 1);
  if (occurrence === undefined) return;
  const startedAt = new Date(now.getTime() - durationSeconds * 1000).toISOString();
  const endedAt = now.toISOString();
  await workspaceRepository.upsertLogs(userId, [{
    habitId: habit.id,
    date,
    occurrence,
    status: 1,
    ...(habit.kind === "timer"
      ? { value: durationSeconds, unit: "seconds", source: "timer" as const }
      : { source: "focus" as const }),
    startedAt,
    endedAt,
    updatedAt: endedAt,
  }]);
}

export class FocusRepository {
  async list(userId: string, limit = 50): Promise<FocusSession[]> {
    await ensureFocusSchema();
    const rows = await db.select().from(focusSessions).where(eq(focusSessions.userId, userId)).orderBy(desc(focusSessions.startedAt)).limit(Math.min(Math.max(limit, 1), 200));
    return rows.map(toSession);
  }

  async getActive(userId: string): Promise<FocusSession | null> {
    await ensureFocusSchema();
    const [row] = await db.select().from(focusSessions).where(and(eq(focusSessions.userId, userId), inArray(focusSessions.status, ["running", "paused"]))).orderBy(desc(focusSessions.startedAt)).limit(1);
    return row ? toSession(row) : null;
  }

  async start(userId: string, input: { kind?: "focus" | "break"; label?: string | null; linkedEntityType?: "task" | "habit" | "goal" | null; linkedEntityId?: string | null; note?: string | null; targetMinutes?: number | null }, now = new Date()): Promise<FocusSession> {
    await ensureFocusSchema();
    if (input.linkedEntityType && input.linkedEntityId) await assertLinkOwned(userId, input.linkedEntityType, input.linkedEntityId);
    if ((input.linkedEntityType && !input.linkedEntityId) || (!input.linkedEntityType && input.linkedEntityId)) {
      throw new ValidationError("Linked entity type and id must be provided together.");
    }

    return await db.transaction(async (tx) => {
      const [active] = await tx.select({ id: focusSessions.id }).from(focusSessions)
        .where(and(eq(focusSessions.userId, userId), inArray(focusSessions.status, ["running", "paused"]))).limit(1);
      if (active) throw new ValidationError("You already have an active focus session.");

      const [row] = await tx.insert(focusSessions).values({
        id: ulid(), userId, status: "running", kind: input.kind ?? "focus",
        label: input.label?.trim() || null,
        startedAt: now, endedAt: null, durationSeconds: 0,
        targetMinutes: input.targetMinutes ?? null,
        linkedEntityType: input.linkedEntityType ?? null,
        linkedEntityId: input.linkedEntityId ?? null,
        note: input.note?.trim() || null,
        createdAt: now, updatedAt: now,
      }).returning();
      return toSession(row!);
    });
  }

  async applyAction(userId: string, sessionId: string, action: "pause" | "resume" | "complete" | "cancel", note?: string | null, now = new Date()): Promise<FocusSession> {
    await ensureFocusSchema();
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(focusSessions).where(and(eq(focusSessions.userId, userId), eq(focusSessions.id, sessionId))).limit(1);
      if (!row) throw new NotFoundError("Focus session not found.");
      const session = toSession(row);

      const invalid = (msg: string) => { throw new ValidationError(msg); };
      if (action === "pause") {
        if (session.status !== "running") invalid("Only a running session can be paused.");
        const durationSeconds = elapsedFocusSeconds(session, now);
        await tx.update(focusSessions).set({ status: "paused", durationSeconds, startedAt: now, updatedAt: now, ...(note !== undefined ? { note: note?.trim() || null } : {}) }).where(eq(focusSessions.id, sessionId));
      } else if (action === "resume") {
        if (session.status !== "paused") invalid("Only a paused session can be resumed.");
        // prevent multiple active sessions (shouldn't happen, but be safe)
        const [other] = await tx.select({ id: focusSessions.id }).from(focusSessions)
          .where(and(eq(focusSessions.userId, userId), inArray(focusSessions.status, ["running", "paused"]))).limit(2);
        const hasOtherActive = (other && other.id !== sessionId);
        if (hasOtherActive) invalid("You already have an active focus session.");
        await tx.update(focusSessions).set({ status: "running", startedAt: now, updatedAt: now, ...(note !== undefined ? { note: note?.trim() || null } : {}) }).where(eq(focusSessions.id, sessionId));
      } else if (action === "complete") {
        if (session.status !== "running" && session.status !== "paused") invalid("Only an active session can be completed.");
        const durationSeconds = elapsedFocusSeconds(session, now);
        await tx.update(focusSessions).set({ status: "completed", durationSeconds, endedAt: now, updatedAt: now, ...(note !== undefined ? { note: note?.trim() || null } : {}) }).where(eq(focusSessions.id, sessionId));
      } else if (action === "cancel") {
        if (session.status !== "running" && session.status !== "paused") invalid("Only an active session can be cancelled.");
        const durationSeconds = elapsedFocusSeconds(session, now);
        await tx.update(focusSessions).set({ status: "cancelled", durationSeconds, endedAt: now, updatedAt: now, ...(note !== undefined ? { note: note?.trim() || null } : {}) }).where(eq(focusSessions.id, sessionId));
      }

      const [updated] = await tx.select().from(focusSessions).where(eq(focusSessions.id, sessionId)).limit(1);
      return toSession(updated!);
    });
    // A completed session linked to a habit logs its check-in (timer habits
    // only at the target duration; tasks/goals never auto-complete).
    // Best-effort after the session itself has committed: a logging failure
    // must not turn a completed session into an error.
    if (action === "complete") {
      try {
        await syncLinkedHabitCheckIn(userId, updated, now);
      } catch {
        // Session completion is the primary outcome; the check-in can be
        // recorded manually from Today/Grid if this sync ever fails.
      }
    }
    return updated;
  }

  async summary(userId: string, now = new Date()): Promise<FocusSummary> {
    await ensureFocusSchema();
    // Read-only aggregation over recent sessions (bounded). No stored metrics.
    const rows = await db.select().from(focusSessions).where(eq(focusSessions.userId, userId)).orderBy(desc(focusSessions.startedAt)).limit(500);
    const sessions = rows.map(toSession);
    const today = now.toISOString().slice(0, 10);
    const d = new Date(`${today}T00:00:00Z`);
    const day = d.getUTCDay();
    const diff = (day + 6) % 7;
    d.setUTCDate(d.getUTCDate() - diff);
    const weekStart = d.toISOString().slice(0, 10);

    let todaySeconds = 0;
    let weekSeconds = 0;
    let completedToday = 0;
    let completedThisWeek = 0;
    for (const s of sessions) {
      if (!isCountedFocusWorkSession(s)) continue; // focus kind, excludes breaks/cancelled
      const secs = elapsedFocusSeconds(s, now);
      // Attribute time to the session's end date when available, else start date.
      const anchorDate = (s.endedAt ?? s.startedAt).slice(0, 10);
      if (anchorDate === today) todaySeconds += secs;
      if (anchorDate >= weekStart && anchorDate <= today) weekSeconds += secs;
      if (s.status === "completed") {
        const endDate = (s.endedAt ?? s.startedAt).slice(0, 10);
        if (endDate === today) completedToday += 1;
        if (endDate >= weekStart && endDate <= today) completedThisWeek += 1;
      }
    }
    return { todaySeconds, weekSeconds, completedToday, completedThisWeek };
  }
}

export const focusRepository = new FocusRepository();
