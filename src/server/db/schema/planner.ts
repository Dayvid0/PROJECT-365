import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";

export const calendarEvents = sqliteTable(
  "calendar_events",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location"),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    startMinute: integer("start_minute"),
    endMinute: integer("end_minute"),
    isAllDay: integer("is_all_day", { mode: "boolean" }).notNull().default(false),
    timezone: text("timezone").notNull().default("UTC"),
    color: text("color"),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("calendar_events_user_range_idx").on(table.userId, table.startDate, table.endDate),
    index("calendar_events_user_archived_idx").on(table.userId, table.archivedAt),
    check("calendar_events_date_order_check", sql`${table.endDate} >= ${table.startDate}`),
    check(
      "calendar_events_start_minute_check",
      sql`${table.startMinute} IS NULL OR (${table.startMinute} >= 0 AND ${table.startMinute} <= 1439)`
    ),
    check(
      "calendar_events_end_minute_check",
      sql`${table.endMinute} IS NULL OR (${table.endMinute} >= 0 AND ${table.endMinute} <= 1439)`
    ),
    check(
      "calendar_events_time_order_check",
      sql`${table.startMinute} IS NULL OR ${table.endMinute} IS NULL OR ${table.endMinute} > ${table.startMinute}`
    ),
    check(
      "calendar_events_all_day_check",
      sql`${table.isAllDay} = 0 OR (${table.startMinute} IS NULL AND ${table.endMinute} IS NULL)`
    ),
    check(
      "calendar_events_multiday_timed_check",
      sql`${table.startDate} = ${table.endDate} OR ${table.isAllDay} = 1`
    ),
  ]
);

export type CalendarEventRow = typeof calendarEvents.$inferSelect;
