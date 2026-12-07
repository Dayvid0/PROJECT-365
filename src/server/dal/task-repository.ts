import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import { addDays } from "@/domain/schedule";
import { addMonthsToDateKey, generateTaskOccurrenceDates, normaliseTaskTags, subtaskParentError, taskDueOnForOccurrence, applyTaskAction } from "@/domain/tasks";
import type { Task, TaskEvent, TaskRecurrenceRule, TaskState, TaskTransitionAction } from "@/domain/tasks";
import type {
  CreateTaskInput,
  CreateTaskRecurrenceRuleInput,
  TaskQueryInput,
  UpdateTaskInput,
  UpdateTaskRecurrenceRuleInput,
} from "@/domain/validation";
import { db, type DbExecutor } from "@/server/db";
import { taskEvents, taskRecurrenceRules, tasks, type TaskEventRow, type TaskRecurrenceRuleRow, type TaskRow } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";

const DEFAULT_LIMIT = 100;
const MAX_LIST_LIMIT = 200;
const MAX_RULES_PER_RUN = 500;

function nowDate(now?: Date): Date {
  return now ?? new Date();
}

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toTask(row: TaskRow): Task {
  return {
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
    completedAt: toIso(row.completedAt),
    cancelledAt: toIso(row.cancelledAt),
    archivedAt: toIso(row.archivedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRule(row: TaskRecurrenceRuleRow): TaskRecurrenceRule {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    notes: row.notes,
    priority: row.priority,
    energy: row.energy,
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    timezone: row.timezone,
    dueOffsetDays: row.dueOffsetDays,
    frequency: row.frequency,
    interval: row.interval,
    weekdays: row.weekdays ?? [],
    dayOfMonth: row.dayOfMonth,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    maxOccurrences: row.maxOccurrences,
    tags: row.tags ?? [],
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toEvent(row: TaskEventRow): TaskEvent {
  return {
    id: row.id,
    userId: row.userId,
    taskId: row.taskId,
    kind: row.kind,
    fromValue: row.fromValue,
    toValue: row.toValue,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function cleanText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeTags(tags: string[] | undefined): string[] {
  return normaliseTaskTags(tags ?? []);
}

function dateOnlyUtc(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function assertDateKey(value: string, label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ValidationError(`${label} must be YYYY-MM-DD.`);
  return value;
}

function rangeLimit(from: string | undefined, to: string | undefined): void {
  if (from && to) {
    assertDateKey(from, "from");
    assertDateKey(to, "to");
    if (to < from) throw new ValidationError("Range end cannot be before the start.");
    // 366 day bound
    const start = new Date(`${from}T00:00:00Z`).getTime();
    const end = new Date(`${to}T00:00:00Z`).getTime();
    if ((end - start) / 86_400_000 > 366) {
      throw new ValidationError("Date range cannot exceed 366 days.");
    }
  }
}

async function getOwnedTaskRow(userId: string, taskId: string, executor: DbExecutor = db): Promise<TaskRow> {
  const [row] = await executor
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.id, taskId)))
    .limit(1);
  if (!row) throw new NotFoundError("Task not found.");
  return row;
}

async function getOwnedRuleRow(userId: string, ruleId: string, executor: DbExecutor = db): Promise<TaskRecurrenceRuleRow> {
  const [row] = await executor
    .select()
    .from(taskRecurrenceRules)
    .where(and(eq(taskRecurrenceRules.userId, userId), eq(taskRecurrenceRules.id, ruleId)))
    .limit(1);
  if (!row) throw new NotFoundError("Recurrence rule not found.");
  return row;
}

async function assertOwnedParent(
  userId: string,
  parentTaskId: string | null | undefined,
  childTaskId: string | null,
  executor: DbExecutor
): Promise<void> {
  if (parentTaskId == null) return;
  const parent = await getOwnedTaskRow(userId, parentTaskId, executor);
  const err = subtaskParentError({
    parentId: parent.id,
    childId: childTaskId,
    parentIsSubtask: parent.parentTaskId != null,
  });
  if (err) throw new ValidationError(err);
}

async function recordEvent(
  executor: DbExecutor,
  values: {
    userId: string;
    taskId: string;
    kind: TaskEvent["kind"];
    fromValue?: string | null;
    toValue?: string | null;
    occurredAt: Date;
  }
): Promise<void> {
  await executor.insert(taskEvents).values({
    id: ulid(),
    userId: values.userId,
    taskId: values.taskId,
    kind: values.kind,
    fromValue: values.fromValue ?? null,
    toValue: values.toValue ?? null,
    occurredAt: values.occurredAt,
    createdAt: values.occurredAt,
  });
}

function taskState(row: Pick<TaskRow, "status" | "completedAt" | "cancelledAt" | "archivedAt">): TaskState {
  return {
    status: row.status,
    completedAt: toIso(row.completedAt),
    cancelledAt: toIso(row.cancelledAt),
    archivedAt: toIso(row.archivedAt),
  };
}

function ruleTemplate(row: TaskRecurrenceRuleRow) {
  return {
    frequency: row.frequency,
    interval: row.interval,
    weekdays: row.weekdays ?? [],
    dayOfMonth: row.dayOfMonth,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    maxOccurrences: row.maxOccurrences,
  };
}

function occurrenceTemplateMatchesRule(task: TaskRow, rule: TaskRecurrenceRuleRow): boolean {
  const dueOn = taskDueOnForOccurrence(task.occurrenceOn ?? "", rule.dueOffsetDays);
  const tagsA = JSON.stringify(task.tags ?? []);
  const tagsB = JSON.stringify(rule.tags ?? []);
  return (
    task.title === rule.title &&
    (task.notes ?? null) === (rule.notes ?? null) &&
    task.priority === rule.priority &&
    task.energy === rule.energy &&
    (task.startMinute ?? null) === (rule.startMinute ?? null) &&
    (task.endMinute ?? null) === (rule.endMinute ?? null) &&
    task.timezone === rule.timezone &&
    (task.scheduledOn ?? null) === (task.occurrenceOn ?? null) &&
    (task.dueOn ?? null) === (dueOn ?? null) &&
    tagsA === tagsB &&
    task.status === "pending" &&
    task.completedAt == null &&
    task.cancelledAt == null &&
    task.archivedAt == null
  );
}

async function hasUserChanges(executor: DbExecutor, userId: string, taskId: string): Promise<boolean> {
  const [row] = await executor
    .select({ id: taskEvents.id })
    .from(taskEvents)
    .where(
      and(
        eq(taskEvents.userId, userId),
        eq(taskEvents.taskId, taskId),
        inArray(taskEvents.kind, ["status_changed", "rescheduled", "edited", "archived", "restored"])
      )
    )
    .limit(1);
  return Boolean(row);
}

export interface TaskListResult {
  tasks: Task[];
  nextCursor: string | null;
}

export interface EnsureOccurrencesResult {
  ruleId: string;
  created: number;
  horizonThrough: string;
}

export interface EndRuleResult {
  rule: TaskRecurrenceRule;
  deletedFutureOccurrences: number;
}

export class TaskRepository {
  async list(userId: string, filters: TaskQueryInput): Promise<TaskListResult> {
    rangeLimit(filters.from, filters.to);
    const limit = Math.min(filters.limit ?? DEFAULT_LIMIT, MAX_LIST_LIMIT);
    const conditions = [eq(tasks.userId, userId)];

    if (filters.includeArchived !== "1") {
      conditions.push(isNull(tasks.archivedAt));
    }

    if (filters.status && filters.status !== "all") {
      conditions.push(eq(tasks.status, filters.status));
    }

    if (filters.from) conditions.push(or(gte(tasks.scheduledOn, filters.from), gte(tasks.dueOn, filters.from))!);
    if (filters.to) conditions.push(or(lte(tasks.scheduledOn, filters.to), lte(tasks.dueOn, filters.to))!);

    const today = dateOnlyUtc(new Date());
    if (filters.due === "overdue") {
      conditions.push(lt(tasks.dueOn, today));
      conditions.push(inArray(tasks.status, ["pending", "in_progress"]));
    } else if (filters.due === "today") {
      conditions.push(eq(tasks.dueOn, today));
    } else if (filters.due === "upcoming") {
      conditions.push(gt(tasks.dueOn, today));
    }

    if (filters.scheduled === "yes") conditions.push(sql`${tasks.scheduledOn} IS NOT NULL`);
    if (filters.scheduled === "no") conditions.push(isNull(tasks.scheduledOn));
    if (filters.parentId) conditions.push(eq(tasks.parentTaskId, filters.parentId));
    if (filters.tag) conditions.push(sql`exists (select 1 from json_each(${tasks.tags}) where value = ${filters.tag.toLowerCase()})`);
    if (filters.q) {
      const pattern = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
      conditions.push(or(sql`${tasks.title} LIKE ${pattern} ESCAPE '\\'`, sql`${tasks.notes} LIKE ${pattern} ESCAPE '\\'`)!);
    }
    if (filters.cursor) {
      conditions.push(lt(tasks.id, filters.cursor));
    }

    const rows = await db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(desc(tasks.createdAt), desc(tasks.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit).map(toTask);
    const nextCursor = rows.length > limit ? page[page.length - 1]?.id ?? null : null;
    return { tasks: page, nextCursor };
  }

  async get(userId: string, taskId: string): Promise<Task> {
    return toTask(await getOwnedTaskRow(userId, taskId));
  }

  async getEvents(userId: string, taskId: string): Promise<TaskEvent[]> {
    await getOwnedTaskRow(userId, taskId);
    const rows = await db
      .select()
      .from(taskEvents)
      .where(and(eq(taskEvents.userId, userId), eq(taskEvents.taskId, taskId)))
      .orderBy(desc(taskEvents.occurredAt), desc(taskEvents.id));
    return rows.map(toEvent);
  }

  async create(userId: string, input: CreateTaskInput, now = nowDate()): Promise<Task> {
    const id = ulid();
    const title = input.title.trim();
    if (!title) throw new ValidationError("Title is required.");
    const tags = normalizeTags(input.tags);
    const timezone = input.timezone ?? "UTC";
    const scheduledOn = input.scheduledOn ?? null;
    const dueOn = input.dueOn ?? null;
    const startMinute = input.startMinute ?? null;
    const endMinute = input.endMinute ?? null;
    if (startMinute != null && endMinute != null && endMinute <= startMinute) {
      throw new ValidationError("End time must be after the start time.");
    }

    return await db.transaction(async (tx) => {
      await assertOwnedParent(userId, input.parentTaskId ?? null, id, tx);

      const row = {
        id,
        userId,
        parentTaskId: input.parentTaskId ?? null,
        title,
        notes: cleanText(input.notes),
        status: input.status ?? "pending",
        priority: input.priority ?? "medium",
        energy: input.energy ?? "medium",
        dueOn,
        scheduledOn,
        startMinute,
        endMinute,
        timezone,
        recurrenceRuleId: null,
        occurrenceOn: null,
        tags,
        position: 0,
        completedAt: null as Date | null,
        cancelledAt: null as Date | null,
        archivedAt: null as Date | null,
        createdAt: now,
        updatedAt: now,
      } as const;

      // Only allow pending on direct create for now; keep domain simple.
      if (row.status !== "pending") {
        throw new ValidationError("New tasks must start as pending.");
      }

      await tx.insert(tasks).values(row);
      await recordEvent(tx, { userId, taskId: id, kind: "created", toValue: "pending", occurredAt: now });
      return toTask((await getOwnedTaskRow(userId, id, tx)));
    });
  }

  async update(userId: string, taskId: string, patch: UpdateTaskInput, now = nowDate()): Promise<Task> {
    return await db.transaction(async (tx) => {
      const existing = await getOwnedTaskRow(userId, taskId, tx);
      let nextState = taskState(existing);
      let stateChanged = false;

      if (patch.action) {
        nextState = applyTaskAction(nextState, patch.action as TaskTransitionAction, now.toISOString());
        stateChanged = true;
      }

      if (patch.parentTaskId !== undefined) {
        await assertOwnedParent(userId, patch.parentTaskId, taskId, tx);
      }

      const nextStart = patch.startMinute !== undefined ? patch.startMinute : existing.startMinute;
      const nextEnd = patch.endMinute !== undefined ? patch.endMinute : existing.endMinute;
      if (nextStart != null && nextEnd != null && nextEnd <= nextStart) {
        throw new ValidationError("End time must be after the start time.");
      }

      const nextScheduledOn = patch.scheduledOn !== undefined ? patch.scheduledOn : existing.scheduledOn;
      const nextDueOn = patch.dueOn !== undefined ? patch.dueOn : existing.dueOn;
      const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
      if (!nextTitle) throw new ValidationError("Title is required.");

      const updateValues = {
        title: nextTitle,
        notes: patch.notes !== undefined ? cleanText(patch.notes) : existing.notes,
        priority: patch.priority ?? existing.priority,
        energy: patch.energy ?? existing.energy,
        dueOn: nextDueOn,
        scheduledOn: nextScheduledOn,
        startMinute: nextStart,
        endMinute: nextEnd,
        timezone: patch.timezone ?? existing.timezone,
        tags: patch.tags !== undefined ? normalizeTags(patch.tags) : (existing.tags ?? []),
        parentTaskId: patch.parentTaskId !== undefined ? patch.parentTaskId : existing.parentTaskId,
        status: nextState.status,
        completedAt: nextState.completedAt ? new Date(nextState.completedAt) : null,
        cancelledAt: nextState.cancelledAt ? new Date(nextState.cancelledAt) : null,
        archivedAt: nextState.archivedAt ? new Date(nextState.archivedAt) : null,
        updatedAt: now,
      };

      await tx
        .update(tasks)
        .set(updateValues)
        .where(and(eq(tasks.userId, userId), eq(tasks.id, taskId)));

      if (stateChanged) {
        const prev = taskState(existing);
        if (prev.status !== nextState.status) {
          await recordEvent(tx, {
            userId,
            taskId,
            kind: "status_changed",
            fromValue: prev.status,
            toValue: nextState.status,
            occurredAt: now,
          });
        }
        if (prev.archivedAt !== nextState.archivedAt) {
          await recordEvent(tx, {
            userId,
            taskId,
            kind: nextState.archivedAt ? "archived" : "restored",
            fromValue: prev.archivedAt,
            toValue: nextState.archivedAt,
            occurredAt: now,
          });
        }
      }

      const scheduledChanged = (existing.scheduledOn ?? null) !== (nextScheduledOn ?? null)
        || (existing.startMinute ?? null) !== (nextStart ?? null)
        || (existing.endMinute ?? null) !== (nextEnd ?? null);
      if (scheduledChanged) {
        await recordEvent(tx, {
          userId,
          taskId,
          kind: "rescheduled",
          fromValue: existing.scheduledOn,
          toValue: nextScheduledOn,
          occurredAt: now,
        });
      }

      const edited = patch.title !== undefined || patch.notes !== undefined || patch.priority !== undefined
        || patch.energy !== undefined || patch.dueOn !== undefined || patch.tags !== undefined
        || patch.parentTaskId !== undefined || patch.timezone !== undefined;
      if (edited) {
        await recordEvent(tx, { userId, taskId, kind: "edited", occurredAt: now });
      }

      return toTask(await getOwnedTaskRow(userId, taskId, tx));
    });
  }

  async archive(userId: string, taskId: string, now = nowDate()): Promise<Task> {
    return this.update(userId, taskId, { action: "archive" }, now);
  }

  async listRules(userId: string): Promise<TaskRecurrenceRule[]> {
    const rows = await db
      .select()
      .from(taskRecurrenceRules)
      .where(eq(taskRecurrenceRules.userId, userId))
      .orderBy(desc(taskRecurrenceRules.createdAt), desc(taskRecurrenceRules.id));
    return rows.map(toRule);
  }

  async getRule(userId: string, ruleId: string): Promise<TaskRecurrenceRule> {
    return toRule(await getOwnedRuleRow(userId, ruleId));
  }

  async createRule(userId: string, input: CreateTaskRecurrenceRuleInput, now = nowDate()): Promise<{ rule: TaskRecurrenceRule; created: number }> {
    const ruleId = ulid();
    const title = input.title.trim();
    if (!title) throw new ValidationError("Title is required.");
    const tags = normalizeTags(input.tags);
    const timezone = input.timezone ?? "UTC";
    const startMinute = input.startMinute ?? null;
    const endMinute = input.endMinute ?? null;
    if (startMinute != null && endMinute != null && endMinute <= startMinute) {
      throw new ValidationError("End time must be after the start time.");
    }
    if (input.endsOn && input.endsOn < input.startsOn) {
      throw new ValidationError("End date cannot be before the start date.");
    }

    const row = {
      id: ruleId,
      userId,
      title,
      notes: cleanText(input.notes),
      priority: input.priority ?? "medium",
      energy: input.energy ?? "medium",
      startMinute,
      endMinute,
      timezone,
      dueOffsetDays: input.dueOffsetDays ?? null,
      frequency: input.frequency,
      interval: input.interval ?? 1,
      weekdays: input.weekdays ?? [],
      dayOfMonth: input.dayOfMonth ?? null,
      startsOn: input.startsOn,
      endsOn: input.endsOn ?? null,
      maxOccurrences: input.maxOccurrences ?? null,
      tags,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    } as const;

    if (row.frequency === "weekly" && (row.weekdays?.length ?? 0) === 0) {
      throw new ValidationError("Weekly recurrence requires at least one weekday.");
    }

    const createdCount = await db.transaction(async (tx) => {
      await tx.insert(taskRecurrenceRules).values(row);
      const throughDate = addMonthsToDateKey(dateOnlyUtc(now), 12);
      const ensured = await this.ensureOccurrencesWithExecutor(tx, userId, { ...row } as TaskRecurrenceRuleRow, throughDate, now);
      return ensured.created;
    });
    return { rule: await this.getRule(userId, ruleId), created: createdCount };
  }

  async updateRule(
    userId: string,
    ruleId: string,
    patch: UpdateTaskRecurrenceRuleInput,
    now = nowDate()
  ): Promise<{ rule: TaskRecurrenceRule; created: number; deletedFutureOccurrences: number }> {
    return await db.transaction(async (tx) => {
      const existing = await getOwnedRuleRow(userId, ruleId, tx);

      const nextStart = patch.startMinute !== undefined ? patch.startMinute : existing.startMinute;
      const nextEnd = patch.endMinute !== undefined ? patch.endMinute : existing.endMinute;
      if (nextStart != null && nextEnd != null && nextEnd <= nextStart) {
        throw new ValidationError("End time must be after the start time.");
      }

      const nextStartsOn = patch.startsOn ?? existing.startsOn;
      const nextEndsOn = patch.endsOn !== undefined ? patch.endsOn : existing.endsOn;
      if (nextEndsOn && nextEndsOn < nextStartsOn) {
        throw new ValidationError("End date cannot be before the start date.");
      }

      const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
      if (!nextTitle) throw new ValidationError("Title is required.");

      const nextValues = {
        title: nextTitle,
        notes: patch.notes !== undefined ? cleanText(patch.notes) : existing.notes,
        priority: patch.priority ?? existing.priority,
        energy: patch.energy ?? existing.energy,
        startMinute: nextStart,
        endMinute: nextEnd,
        timezone: patch.timezone ?? existing.timezone,
        dueOffsetDays: patch.dueOffsetDays !== undefined ? patch.dueOffsetDays : existing.dueOffsetDays,
        frequency: patch.frequency ?? existing.frequency,
        interval: patch.interval ?? existing.interval,
        weekdays: patch.weekdays !== undefined ? patch.weekdays : (existing.weekdays ?? []),
        dayOfMonth: patch.dayOfMonth !== undefined ? patch.dayOfMonth : existing.dayOfMonth,
        startsOn: nextStartsOn,
        endsOn: nextEndsOn,
        maxOccurrences: patch.maxOccurrences !== undefined ? patch.maxOccurrences : existing.maxOccurrences,
        tags: patch.tags !== undefined ? normalizeTags(patch.tags) : (existing.tags ?? []),
        isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
        updatedAt: now,
      };

      if (nextValues.frequency === "weekly" && (nextValues.weekdays?.length ?? 0) === 0) {
        throw new ValidationError("Weekly recurrence requires at least one weekday.");
      }

      await tx
        .update(taskRecurrenceRules)
        .set(nextValues)
        .where(and(eq(taskRecurrenceRules.userId, userId), eq(taskRecurrenceRules.id, ruleId)));

      const updated = await getOwnedRuleRow(userId, ruleId, tx);
      const today = dateOnlyUtc(now);
      const throughDate = addMonthsToDateKey(today, 12);
      const desiredDates = new Set(
        updated.isActive ? generateTaskOccurrenceDates(ruleTemplate(updated), throughDate) : []
      );

      // Remove only future, uncompleted, unedited generated occurrences that are no longer desired.
      const futureRows = await tx
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.recurrenceRuleId, ruleId),
            gt(tasks.occurrenceOn, today)
          )
        );

      let deletedFutureOccurrences = 0;
      for (const row of futureRows) {
        const occurrenceOn = row.occurrenceOn;
        if (!occurrenceOn) continue;
        if (desiredDates.has(occurrenceOn)) continue;
        if (row.status !== "pending" || row.completedAt || row.cancelledAt || row.archivedAt) continue;
        // Conservative: if there are user changes/events, keep it.
        if (await hasUserChanges(tx, userId, row.id)) continue;
        // Only delete rows that still look like untouched generated occurrences.
        if (!occurrenceTemplateMatchesRule(row, existing)) continue;
        await tx.delete(tasks).where(and(eq(tasks.userId, userId), eq(tasks.id, row.id)));
        deletedFutureOccurrences += 1;
      }

      let created = 0;
      if (updated.isActive) {
        const ensured = await this.ensureOccurrencesWithExecutor(tx, userId, updated, throughDate, now);
        created = ensured.created;
      }

      return { rule: toRule(updated), created, deletedFutureOccurrences };
    });
  }

  async endRule(userId: string, ruleId: string, now = nowDate()): Promise<EndRuleResult> {
    return await db.transaction(async (tx) => {
      const existing = await getOwnedRuleRow(userId, ruleId, tx);
      const today = dateOnlyUtc(now);
      const endsOn = existing.endsOn && existing.endsOn < today ? existing.endsOn : addDays(today, -1);

      await tx
        .update(taskRecurrenceRules)
        .set({ isActive: false, endsOn, updatedAt: now })
        .where(and(eq(taskRecurrenceRules.userId, userId), eq(taskRecurrenceRules.id, ruleId)));

      const futureRows = await tx
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.recurrenceRuleId, ruleId),
            gt(tasks.occurrenceOn, today)
          )
        );

      let deletedFutureOccurrences = 0;
      for (const row of futureRows) {
        if (row.status !== "pending" || row.completedAt || row.cancelledAt || row.archivedAt) continue;
        if (await hasUserChanges(tx, userId, row.id)) continue;
        // only delete untouched generated occurrences
        if (!occurrenceTemplateMatchesRule(row, existing)) continue;
        await tx.delete(tasks).where(and(eq(tasks.userId, userId), eq(tasks.id, row.id)));
        deletedFutureOccurrences += 1;
      }

      const updated = await getOwnedRuleRow(userId, ruleId, tx);
      return { rule: toRule(updated), deletedFutureOccurrences };
    });
  }

  async ensureOccurrences(userId: string, ruleId: string, throughDate: string, now = nowDate()): Promise<EnsureOccurrencesResult> {
    const rule = await getOwnedRuleRow(userId, ruleId);
    return await db.transaction(async (tx) => this.ensureOccurrencesWithExecutor(tx, userId, rule, throughDate, now));
  }

  async ensureAllOccurrences(throughDate: string, now = nowDate(), userId?: string): Promise<{ rulesProcessed: number; tasksCreated: number; horizonThrough: string }> {
    const horizonThrough = assertDateKey(throughDate, "throughDate");
    const conditions = [eq(taskRecurrenceRules.isActive, true)];
    if (userId) conditions.push(eq(taskRecurrenceRules.userId, userId));

    const activeRules = await db
      .select()
      .from(taskRecurrenceRules)
      .where(and(...conditions))
      .orderBy(asc(taskRecurrenceRules.createdAt), asc(taskRecurrenceRules.id))
      .limit(MAX_RULES_PER_RUN);

    let tasksCreated = 0;
    for (const rule of activeRules) {
      const result = await db.transaction(async (tx) =>
        this.ensureOccurrencesWithExecutor(tx, rule.userId, rule, horizonThrough, now)
      );
      tasksCreated += result.created;
    }

    return { rulesProcessed: activeRules.length, tasksCreated, horizonThrough };
  }

  private async ensureOccurrencesWithExecutor(
    executor: DbExecutor,
    userId: string,
    rule: TaskRecurrenceRuleRow,
    throughDate: string,
    now: Date
  ): Promise<EnsureOccurrencesResult> {
    if (rule.userId !== userId) throw new NotFoundError("Recurrence rule not found.");
    if (!rule.isActive) {
      return { ruleId: rule.id, created: 0, horizonThrough: throughDate };
    }

    const horizonThrough = assertDateKey(throughDate, "throughDate");
    const cappedThrough = rule.endsOn && rule.endsOn < horizonThrough ? rule.endsOn : horizonThrough;
    const dates = generateTaskOccurrenceDates(ruleTemplate(rule), cappedThrough);

    let created = 0;
    for (const occurrenceOn of dates) {
      const taskId = ulid();
      const dueOn = taskDueOnForOccurrence(occurrenceOn, rule.dueOffsetDays);
      const inserted = await executor
        .insert(tasks)
        .values({
          id: taskId,
          userId,
          parentTaskId: null,
          title: rule.title,
          notes: rule.notes,
          status: "pending",
          priority: rule.priority,
          energy: rule.energy,
          dueOn,
          scheduledOn: occurrenceOn,
          startMinute: rule.startMinute,
          endMinute: rule.endMinute,
          timezone: rule.timezone,
          recurrenceRuleId: rule.id,
          occurrenceOn,
          tags: rule.tags ?? [],
          position: 0,
          completedAt: null,
          cancelledAt: null,
          archivedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({
          target: [tasks.userId, tasks.recurrenceRuleId, tasks.occurrenceOn],
        })
        .returning({ id: tasks.id });

      if (inserted.length > 0) {
        created += 1;
        await recordEvent(executor, {
          userId,
          taskId: inserted[0]!.id,
          kind: "recurrence_generated",
          toValue: occurrenceOn,
          occurredAt: now,
        });
      }
    }

    return { ruleId: rule.id, created, horizonThrough: cappedThrough };
  }
}

export const taskRepository = new TaskRepository();
