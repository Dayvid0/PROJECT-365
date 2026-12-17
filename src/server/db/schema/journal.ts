import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";
import { goals } from "./goals";
import { habits } from "./workspace";

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    entryDate: text("entry_date").notNull(),
    title: text("title"),
    body: text("body").notNull().default(""),
    feeling: text("feeling", { enum: ["calm", "grateful", "tired", "anxious", "hopeful"] }),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
    source: text("source", { enum: ["manual", "weekly_review"] }).notNull().default("manual"),
    sourceWeekStart: text("source_week_start"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    // Phase 0 / Journal Redesign — additive columns. Existing rows stay valid.
    bodyPlain: text("body_plain"),
    wordCount: integer("word_count").notNull().default(0),
    feelings: text("feelings", { mode: "json" }).$type<string[]>().notNull().default([]),
    feelingIntensity: integer("feeling_intensity"),
    energy: integer("energy"),
    influences: text("influences", { mode: "json" }).$type<string[]>().notNull().default([]),
    linkedGoalId: text("linked_goal_id").references(() => goals.id, { onDelete: "set null" }),
    linkedHabitId: text("linked_habit_id").references(() => habits.id, { onDelete: "set null" }),
    isStarred: integer("is_starred", { mode: "boolean" }).notNull().default(false),
    isOneLine: integer("is_one_line", { mode: "boolean" }).notNull().default(false),
    isDraft: integer("is_draft", { mode: "boolean" }).notNull().default(false),
    unlockAt: integer("unlock_at", { mode: "timestamp_ms" }),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    index("journal_entries_user_date_idx").on(table.userId, table.entryDate),
    index("journal_entries_user_updated_idx").on(table.userId, table.updatedAt),
    index("journal_entries_user_starred_idx").on(table.userId, table.isStarred),
    index("journal_entries_user_deleted_idx").on(table.userId, table.deletedAt),
  ]
);

export type JournalEntryRow = typeof journalEntries.$inferSelect;

export const journalEntryVersions = sqliteTable(
  "journal_entry_versions",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    entryId: text("entry_id").notNull().references(() => journalEntries.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title"),
    body: text("body").notNull().default(""),
    savedAt: integer("saved_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [index("journal_entry_versions_entry_version_idx").on(table.entryId, table.version)]
);

export type JournalEntryVersionRow = typeof journalEntryVersions.$inferSelect;

export const journalSettings = sqliteTable("journal_settings", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  pinHash: text("pin_hash"),
  pinFailedAttempts: integer("pin_failed_attempts").notNull().default(0),
  pinLockedUntil: integer("pin_locked_until", { mode: "timestamp_ms" }),
  lockTimeoutMinutes: integer("lock_timeout_minutes").notNull().default(5),
  blurPreviews: integer("blur_previews", { mode: "boolean" }).notNull().default(false),
  reminderTime: text("reminder_time"),
  reminderEnabled: integer("reminder_enabled", { mode: "boolean" }).notNull().default(false),
  timezone: text("timezone"),
  freezesPerMonth: integer("freezes_per_month").notNull().default(2),
  shareStreakOnly: integer("share_streak_only", { mode: "boolean" }).notNull().default(false),
  dismissedInsights: text("dismissed_insights", { mode: "json" })
    .$type<Record<string, number>>()
    .notNull()
    .default({}),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export type JournalSettingsRow = typeof journalSettings.$inferSelect;

export const journalStreakFreezes = sqliteTable(
  "journal_streak_freezes",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    frozenDate: text("frozen_date").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("journal_streak_freezes_user_date_uidx").on(table.userId, table.frozenDate)]
);

export type JournalStreakFreezeRow = typeof journalStreakFreezes.$inferSelect;

export const journalPrompts = sqliteTable("journal_prompts", {
  id: text("id").primaryKey(),
  category: text("category", {
    enum: ["gratitude", "work", "relationships", "energy", "tomorrow"],
  }).notNull(),
  text: text("text").notNull(),
});

export type JournalPromptRow = typeof journalPrompts.$inferSelect;

export const journalPinnedPrompts = sqliteTable(
  "journal_pinned_prompts",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("journal_pinned_prompts_user_prompt_uidx").on(table.userId, table.promptId)]
);

export type JournalPinnedPromptRow = typeof journalPinnedPrompts.$inferSelect;

export const journalAttachments = sqliteTable(
  "journal_attachments",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    entryId: text("entry_id").notNull().references(() => journalEntries.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("journal_attachments_entry_idx").on(table.entryId),
    index("journal_attachments_user_idx").on(table.userId),
  ]
);

export type JournalAttachmentRow = typeof journalAttachments.$inferSelect;
