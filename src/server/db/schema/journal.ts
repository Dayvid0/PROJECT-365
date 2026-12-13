import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";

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
  },
  (table) => [
    index("journal_entries_user_date_idx").on(table.userId, table.entryDate),
    index("journal_entries_user_updated_idx").on(table.userId, table.updatedAt),
  ]
);

export type JournalEntryRow = typeof journalEntries.$inferSelect;
