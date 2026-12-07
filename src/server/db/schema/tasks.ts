import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import {
  TASK_ENERGIES,
  TASK_EVENT_KINDS,
  TASK_PRIORITIES,
  TASK_RECURRENCE_FREQUENCIES,
  TASK_STATUSES,
} from "@/lib/constants";
import { users } from "./auth";

export const taskRecurrenceRules = sqliteTable(
  "task_recurrence_rules",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    notes: text("notes"),
    priority: text("priority", { enum: TASK_PRIORITIES }).notNull().default("medium"),
    energy: text("energy", { enum: TASK_ENERGIES }).notNull().default("medium"),
    startMinute: integer("start_minute"),
    endMinute: integer("end_minute"),
    timezone: text("timezone").notNull().default("UTC"),
    dueOffsetDays: integer("due_offset_days"),
    frequency: text("frequency", { enum: TASK_RECURRENCE_FREQUENCIES }).notNull(),
    interval: integer("interval").notNull().default(1),
    weekdays: text("weekdays", { mode: "json" }).$type<number[]>().notNull().default(sql`'[]'`),
    dayOfMonth: integer("day_of_month"),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on"),
    maxOccurrences: integer("max_occurrences"),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("task_recurrence_rules_user_active_idx").on(table.userId, table.isActive),
    index("task_recurrence_rules_user_starts_idx").on(table.userId, table.startsOn),
    check("task_recurrence_interval_check", sql`${table.interval} >= 1 AND ${table.interval} <= 365`),
  ]
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    parentTaskId: text("parent_task_id"),
    title: text("title").notNull(),
    notes: text("notes"),
    status: text("status", { enum: TASK_STATUSES }).notNull().default("pending"),
    priority: text("priority", { enum: TASK_PRIORITIES }).notNull().default("medium"),
    energy: text("energy", { enum: TASK_ENERGIES }).notNull().default("medium"),
    dueOn: text("due_on"),
    scheduledOn: text("scheduled_on"),
    startMinute: integer("start_minute"),
    endMinute: integer("end_minute"),
    timezone: text("timezone").notNull().default("UTC"),
    recurrenceRuleId: text("recurrence_rule_id").references(() => taskRecurrenceRules.id, {
      onDelete: "set null",
    }),
    occurrenceOn: text("occurrence_on"),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    position: integer("position").notNull().default(0),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "tasks_parent_task_id_fk",
      columns: [table.parentTaskId],
      foreignColumns: [table.id],
    }).onDelete("set null"),
    index("tasks_user_status_due_idx").on(table.userId, table.status, table.dueOn),
    index("tasks_user_scheduled_idx").on(table.userId, table.scheduledOn),
    index("tasks_user_parent_idx").on(table.userId, table.parentTaskId),
    index("tasks_user_archived_idx").on(table.userId, table.archivedAt),
    uniqueIndex("tasks_user_rule_occurrence_uidx").on(
      table.userId,
      table.recurrenceRuleId,
      table.occurrenceOn
    ),
    check("tasks_parent_not_self_check", sql`${table.parentTaskId} IS NULL OR ${table.parentTaskId} <> ${table.id}`),
    check("tasks_start_minute_check", sql`${table.startMinute} IS NULL OR (${table.startMinute} >= 0 AND ${table.startMinute} <= 1439)`),
    check("tasks_end_minute_check", sql`${table.endMinute} IS NULL OR (${table.endMinute} >= 0 AND ${table.endMinute} <= 1439)`),
    check(
      "tasks_time_order_check",
      sql`${table.startMinute} IS NULL OR ${table.endMinute} IS NULL OR ${table.endMinute} > ${table.startMinute}`
    ),
  ]
);

export const taskEvents = sqliteTable(
  "task_events",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: TASK_EVENT_KINDS }).notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    occurredAt: integer("occurred_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("task_events_user_task_occurred_idx").on(table.userId, table.taskId, table.occurredAt),
    index("task_events_user_occurred_idx").on(table.userId, table.occurredAt),
  ]
);

export type TaskRow = typeof tasks.$inferSelect;
export type TaskRecurrenceRuleRow = typeof taskRecurrenceRules.$inferSelect;
export type TaskEventRow = typeof taskEvents.$inferSelect;
