import { and, desc, eq } from "drizzle-orm";
import { ulid } from "ulidx";
import type { Goal, GoalLink, GoalMilestone, GoalProgressEntry } from "@/domain/goals";
import { db } from "@/server/db";
import { financeAccounts, financePaymentMethods, financeRecurringRules, financeSubscriptions, financeTransactions, goalLinks, goalMilestones, goalProgressEntries, goals, habits, journalEntries, tasks, type GoalLinkRow, type GoalMilestoneRow, type GoalProgressRow, type GoalRow } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";

function toMilestone(r: GoalMilestoneRow): GoalMilestone {
  return { id: r.id, goalId: r.goalId, title: r.title, dueDate: r.dueDate ?? null, completedAt: r.completedAt ? r.completedAt.toISOString() : null, position: r.position };
}
function toLink(r: GoalLinkRow): GoalLink {
  return { id: r.id, goalId: r.goalId, entityType: r.entityType, entityId: r.entityId, label: r.label ?? null };
}
function toProgress(r: GoalProgressRow): GoalProgressEntry {
  return { id: r.id, goalId: r.goalId, value: r.value, note: r.note ?? null, recordedOn: r.recordedOn, createdAt: r.createdAt.toISOString() };
}
function toGoal(r: GoalRow, milestones: GoalMilestone[] = [], links: GoalLink[] = [], progressHistory: GoalProgressEntry[] = []): Goal {
  return {
    id: r.id, userId: r.userId, title: r.title, description: r.description ?? null,
    targetValue: r.targetValue ?? null, currentValue: r.currentValue ?? 0, unit: r.unit ?? null,
    status: r.status, startDate: r.startDate ?? null, targetDate: r.targetDate ?? null,
    completedAt: r.completedAt ? r.completedAt.toISOString() : null, reviewNote: r.reviewNote ?? null,
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
    milestones, links, progressHistory,
  };
}

export class GoalRepository {
  async list(userId: string): Promise<Goal[]> {
    const rows = await db.select().from(goals).where(eq(goals.userId, userId)).orderBy(desc(goals.updatedAt));
    const ids = rows.map(r => r.id);
    const ms = ids.length ? await db.select().from(goalMilestones).where(eq(goalMilestones.userId, userId)) : [];
    const ls = ids.length ? await db.select().from(goalLinks).where(eq(goalLinks.userId, userId)) : [];
    const ps = ids.length ? await db.select().from(goalProgressEntries).where(eq(goalProgressEntries.userId, userId)).orderBy(desc(goalProgressEntries.recordedOn), desc(goalProgressEntries.createdAt)) : [];
    return rows.map(r => toGoal(
      r,
      ms.filter(m => m.goalId === r.id).map(toMilestone).sort((a,b)=>a.position-b.position),
      ls.filter(l => l.goalId === r.id).map(toLink),
      ps.filter(p => p.goalId === r.id).map(toProgress),
    ));
  }

  async get(userId: string, id: string): Promise<Goal> {
    const [row] = await db.select().from(goals).where(and(eq(goals.userId, userId), eq(goals.id, id))).limit(1);
    if (!row) throw new NotFoundError("Goal not found.");
    const ms = await db.select().from(goalMilestones).where(and(eq(goalMilestones.userId, userId), eq(goalMilestones.goalId, id)));
    const ls = await db.select().from(goalLinks).where(and(eq(goalLinks.userId, userId), eq(goalLinks.goalId, id)));
    const ps = await db.select().from(goalProgressEntries).where(and(eq(goalProgressEntries.userId, userId), eq(goalProgressEntries.goalId, id))).orderBy(desc(goalProgressEntries.recordedOn), desc(goalProgressEntries.createdAt));
    return toGoal(row, ms.map(toMilestone).sort((a,b)=>a.position-b.position), ls.map(toLink), ps.map(toProgress));
  }

  async create(userId: string, input: { title: string; description?: string | null; targetValue?: number | null; currentValue?: number; unit?: string | null; startDate?: string | null; targetDate?: string | null; reviewNote?: string | null }): Promise<Goal> {
    const now = new Date();
    const [row] = await db.insert(goals).values({
      id: ulid(), userId, title: input.title.trim(), description: input.description?.trim() || null,
      targetValue: input.targetValue ?? null, currentValue: input.currentValue ?? 0, unit: input.unit?.trim() || null,
      status: "active", startDate: input.startDate ?? null, targetDate: input.targetDate ?? null,
      completedAt: null, reviewNote: input.reviewNote?.trim() || null, createdAt: now, updatedAt: now,
    }).returning();
    return toGoal(row!, [], [], []);
  }

  async update(userId: string, id: string, patch: Partial<{ title: string; description: string | null; targetValue: number | null; currentValue: number; unit: string | null; status: "active"|"completed"|"archived"; startDate: string | null; targetDate: string | null; reviewNote: string | null }>): Promise<Goal> {
    const existing = await this.get(userId, id);
    const now = new Date();
    const values: Record<string, unknown> = { updatedAt: now };
    if (patch.title !== undefined) values.title = patch.title.trim();
    if (patch.description !== undefined) values.description = patch.description?.trim() || null;
    if (patch.targetValue !== undefined) values.targetValue = patch.targetValue;
    if (patch.currentValue !== undefined) values.currentValue = patch.currentValue;
    if (patch.unit !== undefined) values.unit = patch.unit?.trim() || null;
    if (patch.startDate !== undefined) values.startDate = patch.startDate;
    if (patch.targetDate !== undefined) values.targetDate = patch.targetDate;
    if (patch.reviewNote !== undefined) values.reviewNote = patch.reviewNote?.trim() || null;
    if (patch.status !== undefined) {
      values.status = patch.status;
      if (patch.status === "completed" && existing.status !== "completed") values.completedAt = now;
      if (patch.status !== "completed") values.completedAt = null;
    }
    await db.update(goals).set(values).where(and(eq(goals.userId, userId), eq(goals.id, id)));
    return this.get(userId, id);
  }

  async delete(userId: string, id: string): Promise<void> {
    const res = await db.delete(goals).where(and(eq(goals.userId, userId), eq(goals.id, id))).returning({ id: goals.id });
    if (!res[0]) throw new NotFoundError("Goal not found.");
  }

  async addProgress(userId: string, goalId: string, input: { value: number; note?: string | null; recordedOn: string }): Promise<GoalProgressEntry> {
    await this.get(userId, goalId);
    const now = new Date();
    const [row] = await db.insert(goalProgressEntries).values({ id: ulid(), userId, goalId, value: input.value, note: input.note?.trim() || null, recordedOn: input.recordedOn, createdAt: now }).returning();
    // keep currentValue in sync with latest logged progress
    await db.update(goals).set({ currentValue: input.value, updatedAt: now }).where(and(eq(goals.userId, userId), eq(goals.id, goalId)));
    return toProgress(row!);
  }

  async addMilestone(userId: string, goalId: string, input: { title: string; dueDate?: string | null }): Promise<GoalMilestone> {
    await this.get(userId, goalId);
    const now = new Date();
    const [row] = await db.insert(goalMilestones).values({ id: ulid(), userId, goalId, title: input.title.trim(), dueDate: input.dueDate ?? null, completedAt: null, position: 0, createdAt: now, updatedAt: now }).returning();
    return toMilestone(row!);
  }

  async updateMilestone(userId: string, goalId: string, milestoneId: string, patch: { title?: string; dueDate?: string | null; completed?: boolean }): Promise<GoalMilestone> {
    await this.get(userId, goalId);
    const [existing] = await db.select().from(goalMilestones).where(and(eq(goalMilestones.userId, userId), eq(goalMilestones.goalId, goalId), eq(goalMilestones.id, milestoneId))).limit(1);
    if (!existing) throw new NotFoundError("Milestone not found.");
    const now = new Date();
    await db.update(goalMilestones).set({
      ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      ...(patch.completed !== undefined ? { completedAt: patch.completed ? now : null } : {}),
      updatedAt: now,
    }).where(and(eq(goalMilestones.userId, userId), eq(goalMilestones.id, milestoneId)));
    const [row] = await db.select().from(goalMilestones).where(and(eq(goalMilestones.userId, userId), eq(goalMilestones.id, milestoneId))).limit(1);
    return toMilestone(row!);
  }

  async deleteMilestone(userId: string, goalId: string, milestoneId: string): Promise<void> {
    await this.get(userId, goalId);
    const res = await db.delete(goalMilestones).where(and(eq(goalMilestones.userId, userId), eq(goalMilestones.goalId, goalId), eq(goalMilestones.id, milestoneId))).returning({ id: goalMilestones.id });
    if (!res[0]) throw new NotFoundError("Milestone not found.");
  }

  private async assertEntityOwned(userId: string, entityType: GoalLink["entityType"], entityId: string): Promise<void> {
    const exists = async (table: any, idCol: any, userCol: any) => {
      const [row] = await db.select({ id: idCol }).from(table).where(and(eq(userCol, userId), eq(idCol, entityId))).limit(1);
      return !!row;
    };
    let ok = false;
    if (entityType === "habit") ok = await exists(habits, habits.id, habits.userId);
    else if (entityType === "task") ok = await exists(tasks, tasks.id, tasks.userId);
    else if (entityType === "journal") ok = await exists(journalEntries, journalEntries.id, journalEntries.userId);
    else if (entityType === "finance") {
      ok = await exists(financeAccounts, financeAccounts.id, financeAccounts.userId)
        || await exists(financeTransactions, financeTransactions.id, financeTransactions.userId)
        || await exists(financeRecurringRules, financeRecurringRules.id, financeRecurringRules.userId)
        || await exists(financeSubscriptions, financeSubscriptions.id, financeSubscriptions.userId)
        || await exists(financePaymentMethods, financePaymentMethods.id, financePaymentMethods.userId);
    }
    if (!ok) throw new ValidationError("Linked entity was not found in your workspace.");
  }

  async addLink(userId: string, goalId: string, input: { entityType: GoalLink["entityType"]; entityId: string; label?: string | null }): Promise<GoalLink> {
    await this.get(userId, goalId);
    await this.assertEntityOwned(userId, input.entityType, input.entityId);
    const [row] = await db.insert(goalLinks).values({ id: ulid(), userId, goalId, entityType: input.entityType, entityId: input.entityId, label: input.label?.trim() || null, createdAt: new Date() }).returning();
    return toLink(row!);
  }

  async deleteLink(userId: string, goalId: string, linkId: string): Promise<void> {
    await this.get(userId, goalId);
    const res = await db.delete(goalLinks).where(and(eq(goalLinks.userId, userId), eq(goalLinks.goalId, goalId), eq(goalLinks.id, linkId))).returning({ id: goalLinks.id });
    if (!res[0]) throw new NotFoundError("Link not found.");
  }
}

export const goalRepository = new GoalRepository();
