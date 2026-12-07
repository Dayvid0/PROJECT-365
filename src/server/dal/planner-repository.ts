import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { projectPlannerItems, type PlannerProjection } from "@/domain/planner";
import { db } from "@/server/db";
import { calendarEvents, tasks } from "@/server/db/schema";
import { workspaceRepository } from "@/server/dal/workspace-repository";

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let cursor = from.slice(0, 7);
  const end = to.slice(0, 7);
  while (cursor <= end) {
    out.push(cursor);
    const [y, m] = cursor.split("-").map(Number);
    if (y === undefined || m === undefined) break;
    const next = m === 12 ? `${y + 1}-01` : `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}`;
    cursor = next;
    if (out.length > 24) break;
  }
  return out;
}

export class PlannerRepository {
  async getRange(userId: string, range: { from: string; to: string; includeCancelled?: boolean; includeHabits?: boolean }): Promise<PlannerProjection> {
    const [taskRows, eventRows, habits, schedules, exceptions, user] = await Promise.all([
      db.select().from(tasks).where(
        and(
          eq(tasks.userId, userId),
          isNull(tasks.archivedAt),
          gte(tasks.scheduledOn, range.from),
          lte(tasks.scheduledOn, range.to),
        )
      ),
      db.select().from(calendarEvents).where(
        and(
          eq(calendarEvents.userId, userId),
          isNull(calendarEvents.archivedAt),
          lte(calendarEvents.startDate, range.to),
          gte(calendarEvents.endDate, range.from),
        )
      ),
      workspaceRepository.listHabits(userId),
      workspaceRepository.listSchedules(userId),
      workspaceRepository.listExceptions(userId),
      workspaceRepository.getProfile(userId),
    ]);

    const months = monthsBetween(range.from, range.to);
    const logs = (await Promise.all(months.map((month) => workspaceRepository.listLogs(userId, month)))).flat();

    return projectPlannerItems({
      from: range.from,
      to: range.to,
      timezone: user.timezone || "UTC",
      tasks: taskRows.map((row) => ({
        id: row.id,
        userId: row.userId,
        parentTaskId: row.parentTaskId,
        title: row.title,
        notes: row.notes,
        status: row.status,
        priority: row.priority,
        energy: row.energy,
        dueOn: row.dueOn,
        scheduledOn: row.scheduledOn,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
        timezone: row.timezone,
        recurrenceRuleId: row.recurrenceRuleId,
        occurrenceOn: row.occurrenceOn,
        tags: row.tags ?? [],
        position: row.position,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
        archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      events: eventRows.map((row) => ({
        id: row.id,
        userId: row.userId,
        title: row.title,
        description: row.description,
        location: row.location,
        startDate: row.startDate,
        endDate: row.endDate,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
        isAllDay: row.isAllDay,
        timezone: row.timezone,
        color: row.color,
        archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      habits,
      schedules,
      exceptions,
      logs,
      includeCancelled: range.includeCancelled,
      includeHabits: range.includeHabits,
    });
  }
}

export const plannerRepository = new PlannerRepository();
