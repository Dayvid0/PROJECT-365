import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";

/**
 * ETHOS Phase 2 — achievements, habit streaks and the restore baseline.
 *
 * `achievements` is global configuration (one row per permanent milestone).
 * `user_achievements` records that a user earned a milestone on one habit
 * identity: the row is permanent, so it stores the habit name at the moment of
 * earning and deliberately has NO foreign key to `habits` (workspace restore
 * remaps habit ids and habit deletion must not erase earned milestones).
 * `restore_baseline` marks the user-local date a habit was restored on, so
 * restored habits never count pre-restore dates toward streaks or milestones.
 *
 * No RESOLVE is ever written for a milestone: achievements are separate from
 * the append-only rewards ledger.
 */
export const achievements = sqliteTable(
  "achievements",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    /** Qualifying sessions needed to earn this milestone. */
    threshold: integer("threshold").notNull(),
    /** Stable icon key (not an image URL); the client maps it to a glyph. */
    icon: text("icon").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("achievements_code_uidx").on(table.code)]
);

export const userAchievements = sqliteTable(
  "user_achievements",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Remapped habit id at earning time; intentionally not a foreign key. */
    habitId: text("habit_id").notNull(),
    achievementCode: text("achievement_code").notNull(),
    habitNameSnapshot: text("habit_name_snapshot").notNull(),
    /** User-local calendar date of the qualifying session that reached the threshold. */
    earnedDate: text("earned_date").notNull(),
    earnedAt: integer("earned_at", { mode: "timestamp_ms" }).notNull(),
    /** Consecutive-session streak length at the moment the milestone was reached. */
    streakAtAward: integer("streak_at_award").notNull(),
    /** RESOLVE rule version governing `earned_date`; null when none applied. */
    ruleVersion: integer("rule_version"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("user_achievements_user_habit_code_uidx").on(
      table.userId,
      table.habitId,
      table.achievementCode
    ),
    index("user_achievements_user_earned_idx").on(table.userId, table.earnedDate),
  ]
);

export const restoreBaseline = sqliteTable(
  "restore_baseline",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Remapped habit id from the restore; intentionally not a foreign key. */
    habitId: text("habit_id").notNull(),
    restoredAt: integer("restored_at", { mode: "timestamp_ms" }).notNull(),
    /** User-local date of the restore; earlier dates never count for this habit. */
    restoredDate: text("restored_date").notNull(),
  },
  (table) => [uniqueIndex("restore_baseline_user_habit_uidx").on(table.userId, table.habitId)]
);

export type AchievementRow = typeof achievements.$inferSelect;
export type UserAchievementRow = typeof userAchievements.$inferSelect;
export type RestoreBaselineRow = typeof restoreBaseline.$inferSelect;
