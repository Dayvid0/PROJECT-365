import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";

export const focusSessions = sqliteTable(
  "focus_sessions",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "paused", "completed", "cancelled"] }).notNull().default("running"),
    kind: text("kind", { enum: ["focus", "break"] }).notNull().default("focus"),
    label: text("label"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
    durationSeconds: integer("duration_seconds").notNull().default(0),
    targetMinutes: integer("target_minutes"),
    linkedEntityType: text("linked_entity_type", { enum: ["task", "habit", "goal"] }),
    linkedEntityId: text("linked_entity_id"),
    note: text("note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("focus_sessions_user_status_idx").on(table.userId, table.status),
    index("focus_sessions_user_started_idx").on(table.userId, table.startedAt),
  ]
);

export type FocusSessionRow = typeof focusSessions.$inferSelect;
