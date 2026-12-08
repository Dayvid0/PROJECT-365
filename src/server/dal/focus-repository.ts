import { and, desc, eq, inArray } from "drizzle-orm";
import { ulid } from "ulidx";
import { elapsedFocusSeconds, isCountedFocusWorkSession, type FocusSession, type FocusSummary } from "@/domain/focus";
import { db } from "@/server/db";
import { focusSessions, goals, habits, tasks, type FocusSessionRow } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";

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
    linkedEntityType: r.linkedEntityType ?? null,
    linkedEntityId: r.linkedEntityId ?? null,
    note: r.note ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

async function assertLinkOwned(userId: string, type: "task" | "habit" | "goal", id: string): Promise<void> {
  const table = type === "task" ? tasks : type === "habit" ? habits : goals;
  const idCol = type === "task" ? tasks.id : type === "habit" ? habits.id : goals.id;
  const userCol = type === "task" ? tasks.userId : type === "habit" ? habits.userId : goals.userId;
  const [row] = await db.select({ id: idCol }).from(table).where(and(eq(userCol, userId), eq(idCol, id))).limit(1);
  if (!row) throw new ValidationError("Linked record was not found in your workspace.");
}

export class FocusRepository {
  async list(userId: string, limit = 50): Promise<FocusSession[]> {
    const rows = await db.select().from(focusSessions).where(eq(focusSessions.userId, userId)).orderBy(desc(focusSessions.startedAt)).limit(Math.min(Math.max(limit, 1), 200));
    return rows.map(toSession);
  }

  async getActive(userId: string): Promise<FocusSession | null> {
    const [row] = await db.select().from(focusSessions).where(and(eq(focusSessions.userId, userId), inArray(focusSessions.status, ["running", "paused"]))).orderBy(desc(focusSessions.startedAt)).limit(1);
    return row ? toSession(row) : null;
  }

  async start(userId: string, input: { kind?: "focus" | "break"; label?: string | null; linkedEntityType?: "task" | "habit" | "goal" | null; linkedEntityId?: string | null; note?: string | null }, now = new Date()): Promise<FocusSession> {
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
        linkedEntityType: input.linkedEntityType ?? null,
        linkedEntityId: input.linkedEntityId ?? null,
        note: input.note?.trim() || null,
        createdAt: now, updatedAt: now,
      }).returning();
      return toSession(row!);
    });
  }

  async applyAction(userId: string, sessionId: string, action: "pause" | "resume" | "complete" | "cancel", note?: string | null, now = new Date()): Promise<FocusSession> {
    return await db.transaction(async (tx) => {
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
  }

  async summary(userId: string, now = new Date()): Promise<FocusSummary> {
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
