import { and, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { ulid } from "ulidx";
import type { CalendarEvent, PlannerDateRange } from "@/domain/planner";
import type { CreateCalendarEventInput, UpdateCalendarEventInput } from "@/domain/validation";
import { db } from "@/server/db";
import { calendarEvents, type CalendarEventRow } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function cleanText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function toEvent(row: CalendarEventRow): CalendarEvent {
  return {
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
    archivedAt: toIso(row.archivedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function assertRange(from: string, to: string): void {
  if (to < from) throw new ValidationError("Range end cannot be before the start.");
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  if ((end - start) / 86_400_000 > 366) {
    throw new ValidationError("Date range cannot exceed 366 days.");
  }
}

async function getOwnedRow(userId: string, eventId: string): Promise<CalendarEventRow> {
  const [row] = await db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, eventId)))
    .limit(1);
  if (!row) throw new NotFoundError("Calendar event not found.");
  return row;
}

function validateEventShape(value: {
  startDate: string;
  endDate: string;
  startMinute: number | null;
  endMinute: number | null;
  isAllDay: boolean;
}): void {
  if (value.endDate < value.startDate) throw new ValidationError("End date cannot be before the start date.");
  if (value.startMinute != null && value.endMinute != null && value.endMinute <= value.startMinute) {
    throw new ValidationError("End time must be after the start time.");
  }
  if (value.isAllDay && (value.startMinute != null || value.endMinute != null)) {
    throw new ValidationError("All-day events cannot have start or end times.");
  }
  if (value.startDate !== value.endDate && !value.isAllDay) {
    throw new ValidationError("Multi-day timed events are not supported yet.");
  }
}

export class EventRepository {
  async listRange(userId: string, range: PlannerDateRange, options?: { includeArchived?: boolean }): Promise<CalendarEvent[]> {
    assertRange(range.from, range.to);
    const conditions = [
      eq(calendarEvents.userId, userId),
      lte(calendarEvents.startDate, range.to),
      gte(calendarEvents.endDate, range.from),
    ];
    if (!options?.includeArchived) {
      conditions.push(isNull(calendarEvents.archivedAt));
    }
    const rows = await db
      .select()
      .from(calendarEvents)
      .where(and(...conditions))
      .orderBy(calendarEvents.startDate, calendarEvents.startMinute, desc(calendarEvents.createdAt));
    return rows.map(toEvent);
  }

  async get(userId: string, eventId: string): Promise<CalendarEvent> {
    return toEvent(await getOwnedRow(userId, eventId));
  }

  async create(userId: string, input: CreateCalendarEventInput, now = new Date()): Promise<CalendarEvent> {
    const title = input.title.trim();
    if (!title) throw new ValidationError("Title is required.");
    validateEventShape({
      startDate: input.startDate,
      endDate: input.endDate,
      startMinute: input.startMinute ?? null,
      endMinute: input.endMinute ?? null,
      isAllDay: input.isAllDay ?? false,
    });

    const id = ulid();
    await db.insert(calendarEvents).values({
      id,
      userId,
      title,
      description: cleanText(input.description),
      location: cleanText(input.location),
      startDate: input.startDate,
      endDate: input.endDate,
      startMinute: input.startMinute ?? null,
      endMinute: input.endMinute ?? null,
      isAllDay: input.isAllDay ?? false,
      timezone: input.timezone ?? "UTC",
      color: input.color ?? null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    return this.get(userId, id);
  }

  async update(userId: string, eventId: string, patch: UpdateCalendarEventInput, now = new Date()): Promise<CalendarEvent> {
    const existing = await getOwnedRow(userId, eventId);
    const next = {
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      description: patch.description !== undefined ? cleanText(patch.description) : existing.description,
      location: patch.location !== undefined ? cleanText(patch.location) : existing.location,
      startDate: patch.startDate ?? existing.startDate,
      endDate: patch.endDate ?? existing.endDate,
      startMinute: patch.startMinute !== undefined ? patch.startMinute : existing.startMinute,
      endMinute: patch.endMinute !== undefined ? patch.endMinute : existing.endMinute,
      isAllDay: patch.isAllDay ?? existing.isAllDay,
      timezone: patch.timezone ?? existing.timezone,
      color: patch.color !== undefined ? patch.color : existing.color,
    };
    if (!next.title) throw new ValidationError("Title is required.");
    validateEventShape(next);

    await db
      .update(calendarEvents)
      .set({ ...next, updatedAt: now })
      .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, eventId)));

    return this.get(userId, eventId);
  }

  async archive(userId: string, eventId: string, now = new Date()): Promise<CalendarEvent> {
    await getOwnedRow(userId, eventId);
    await db
      .update(calendarEvents)
      .set({ archivedAt: now, updatedAt: now })
      .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, eventId)));
    return this.get(userId, eventId);
  }
}

export const eventRepository = new EventRepository();
