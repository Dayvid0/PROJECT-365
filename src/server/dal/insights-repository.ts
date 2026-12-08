import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { focusSessions, goalMilestones, goals, journalEntries, readingSessions, tasks } from "@/server/db/schema";
import { workspaceRepository } from "./workspace-repository";
import { financeRepository } from "./finance-repository";

function isoDate(d: Date): string { return d.toISOString().slice(0, 10); }
function addDays(date: string, days: number): string { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return isoDate(d); }

export interface InsightsPayload {
  range: { from: string; to: string };
  productivity: {
    definition: string;
    completedInRange: number;
    completedPreviousRange: number;
    overdueOpen: number;
    scheduledInRange: number;
    completedToday: number;
    hasData: boolean;
  };
  habitConsistency: {
    definition: string;
    completionRatePercent: number | null; // 0-100, null when insufficient data
    scheduledOpportunities: number;
    hasData: boolean;
  };
  finance: {
    definition: string;
    totalCurrentBalanceCents: number | null;
    upcomingObligations30dCents: number | null;
    availableBalanceCents: number | null;
    upcomingCount: number | null;
    hasData: boolean;
  };
  personalDevelopment: {
    definition: string;
    activeGoals: number;
    completedGoals: number;
    milestonesDone: number;
    milestonesTotal: number;
    journalEntriesInRange: number;
    readingSessionsInRange: number;
    focusSecondsInRange: number;
    hasData: boolean;
  };
}

export class InsightsRepository {
  async get(userId: string, now = new Date()): Promise<InsightsPayload> {
    const to = isoDate(now);
    const from = addDays(to, -29); // last 30 days
    const prevFrom = addDays(from, -30);
    const prevTo = addDays(from, -1);
    const today = to;
    const month = to.slice(0, 7);

    const [taskRows, prevTaskRows, overdueRows, scheduledRows, completedTodayRows, goalRows, milestoneRows, journalRows, readingRows, focusRows, snapshot, finance] = await Promise.all([
      db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.userId, userId), eq(tasks.status, "completed"), gte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, from), lte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, to))),
      db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.userId, userId), eq(tasks.status, "completed"), gte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, prevFrom), lte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, prevTo))),
      db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.userId, userId), eq(tasks.status, "pending"), lte(tasks.dueOn, addDays(today, -1)))),
      db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.userId, userId), gte(tasks.scheduledOn, from), lte(tasks.scheduledOn, to))),
      db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.userId, userId), eq(tasks.status, "completed"), gte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, today), lte(sql`date(${tasks.completedAt}/1000,'unixepoch')`, today))),
      db.select().from(goals).where(eq(goals.userId, userId)),
      db.select().from(goalMilestones).where(eq(goalMilestones.userId, userId)),
      db.select({ id: journalEntries.id }).from(journalEntries).where(and(eq(journalEntries.userId, userId), gte(journalEntries.entryDate, from), lte(journalEntries.entryDate, to))),
      db.select({ id: readingSessions.id }).from(readingSessions).where(and(eq(readingSessions.userId, userId), gte(readingSessions.date, from), lte(readingSessions.date, to))),
      db.select().from(focusSessions).where(and(eq(focusSessions.userId, userId), eq(focusSessions.status, "completed"), eq(focusSessions.kind, "focus"))),
      workspaceRepository.getSnapshot(userId, month).catch(() => null),
      financeRepository.getSummary(userId).catch(() => null),
    ]);

    const scheduledOpportunities = snapshot ? Object.values(snapshot.scheduledOpportunities ?? {}).reduce((a, b) => a + b, 0) : 0;
    const completionRatePercent = snapshot && scheduledOpportunities > 0 ? Math.round(snapshot.completionRate * 100) : null;

    const focusSecondsInRange = focusRows
      .filter((r) => (r.endedAt ? isoDate(r.endedAt) : isoDate(r.startedAt)) >= from)
      .reduce((sum, r) => sum + Math.max(0, r.durationSeconds ?? 0), 0);

    const activeGoals = goalRows.filter((g) => g.status === "active").length;
    const completedGoals = goalRows.filter((g) => g.status === "completed").length;
    const milestonesDone = milestoneRows.filter((m) => m.completedAt != null).length;
    const milestonesTotal = milestoneRows.length;

    return {
      range: { from, to },
      productivity: {
        definition: "Task records only (completedAt/scheduledOn/dueOn). Counts, no score.",
        completedInRange: taskRows.length,
        completedPreviousRange: prevTaskRows.length,
        overdueOpen: overdueRows.length,
        scheduledInRange: scheduledRows.length,
        completedToday: completedTodayRows.length,
        hasData: taskRows.length + prevTaskRows.length + overdueRows.length + scheduledRows.length > 0,
      },
      habitConsistency: {
        definition: "Schedule-aware habit completion from existing monthly snapshot (authoritative habit logic).",
        completionRatePercent,
        scheduledOpportunities,
        hasData: scheduledOpportunities > 0,
      },
      finance: {
        definition: "Ledger-derived finance summary (authoritative). Balance/upcoming obligations; no duplicate ledger math.",
        totalCurrentBalanceCents: finance?.totalCurrentBalance ?? null,
        upcomingObligations30dCents: finance?.upcomingObligations30d ?? null,
        availableBalanceCents: finance?.availableBalance ?? null,
        upcomingCount: finance?.upcomingCount ?? null,
        hasData: finance != null,
      },
      personalDevelopment: {
        definition: "Personal goals/milestones, journal entries, reading sessions, and completed focus time in the selected range.",
        activeGoals,
        completedGoals,
        milestonesDone,
        milestonesTotal,
        journalEntriesInRange: journalRows.length,
        readingSessionsInRange: readingRows.length,
        focusSecondsInRange,
        hasData: goalRows.length + journalRows.length + readingRows.length + focusRows.length > 0,
      },
    };
  }
}

export const insightsRepository = new InsightsRepository();
