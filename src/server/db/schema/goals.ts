import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";

export const goals = sqliteTable(
  "goals",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    targetValue: integer("target_value"),
    currentValue: integer("current_value").notNull().default(0),
    unit: text("unit"),
    status: text("status", { enum: ["active", "completed", "archived"] }).notNull().default("active"),
    startDate: text("start_date"),
    targetDate: text("target_date"),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    reviewNote: text("review_note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("goals_user_status_idx").on(table.userId, table.status)]
);

export const goalMilestones = sqliteTable(
  "goal_milestones",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    dueDate: text("due_date"),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    position: integer("position").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("goal_milestones_goal_idx").on(table.goalId)]
);

export const goalLinks = sqliteTable(
  "goal_links",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    entityType: text("entity_type", { enum: ["habit", "task", "finance", "journal"] }).notNull(),
    entityId: text("entity_id").notNull(),
    label: text("label"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("goal_links_goal_idx").on(table.goalId), index("goal_links_user_idx").on(table.userId)]
);

export const goalProgressEntries = sqliteTable(
  "goal_progress_entries",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    value: integer("value").notNull(),
    note: text("note"),
    recordedOn: text("recorded_on").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("goal_progress_goal_idx").on(table.goalId), index("goal_progress_user_idx").on(table.userId)]
);

export type GoalRow = typeof goals.$inferSelect;
export type GoalMilestoneRow = typeof goalMilestones.$inferSelect;
export type GoalLinkRow = typeof goalLinks.$inferSelect;
export type GoalProgressRow = typeof goalProgressEntries.$inferSelect;
