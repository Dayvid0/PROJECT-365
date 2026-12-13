import { and, desc, eq, like, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import { normalizeJournalTags, type JournalEntry } from "@/domain/journal";
import { weekStartFor } from "@/domain/weekly-review";
import type { CreateJournalEntryInput, UpdateJournalEntryInput } from "@/domain/validation";
import { db } from "@/server/db";
import {
  habitLogs,
  habits,
  journalEntries,
  userPreferences,
  weeklyReviews,
  type JournalEntryRow,
} from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";

let journalFeelingSchemaPromise: Promise<void> | null = null;

async function ensureJournalFeelingSchema(): Promise<void> {
  if (journalFeelingSchemaPromise) return journalFeelingSchemaPromise;
  journalFeelingSchemaPromise = (async () => {
    try {
      await db.run(sql.raw("ALTER TABLE `journal_entries` ADD COLUMN `feeling` text"));
    } catch (error) {
      const parts: string[] = [];
      let current: unknown = error;
      while (current) {
        parts.push(current instanceof Error ? current.message : String(current));
        current = (current as { cause?: unknown } | null)?.cause;
      }
      if (!/duplicate column/i.test(parts.join(" "))) throw error;
    }
  })();
  try {
    await journalFeelingSchemaPromise;
  } catch (error) {
    journalFeelingSchemaPromise = null;
    throw error;
  }
}

function toEntry(row: JournalEntryRow): JournalEntry {
  return {
    id: row.id,
    userId: row.userId,
    entryDate: row.entryDate,
    title: row.title ?? null,
    body: row.body,
    feeling: row.feeling ?? null,
    tags: (row.tags ?? []) as string[],
    source: row.source,
    sourceWeekStart: row.sourceWeekStart ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export class JournalRepository {
  /**
   * If the user linked a habit to journaling, saving an entry checks that
   * habit in (complete) for the entry's date. Best effort: a link failure
   * must never fail the journal save itself.
   */
  private async checkInLinkedJournalHabit(userId: string, entryDate: string): Promise<void> {
    try {
      const [preference] = await db
        .select({ journalHabitId: userPreferences.journalHabitId })
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .limit(1);
      const habitId = preference?.journalHabitId;
      if (!habitId) return;
      const [habit] = await db
        .select({ id: habits.id, isActive: habits.isActive })
        .from(habits)
        .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
        .limit(1);
      if (!habit?.isActive) return;
      const now = new Date();
      await db
        .insert(habitLogs)
        .values({
          id: `${userId}:${habitId}:${entryDate}:1`,
          userId,
          habitId,
          date: entryDate,
          status: 1,
          occurrence: 1,
          source: "journal",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [habitLogs.userId, habitLogs.habitId, habitLogs.date, habitLogs.occurrence],
          set: { status: 1, source: "journal", editedAt: now, updatedAt: now },
        });
    } catch (error) {
      console.warn("[journal] Linked habit check-in unavailable:", error instanceof Error ? error.name : "unknown");
    }
  }

  async list(userId: string, opts?: { q?: string; tag?: string; from?: string; to?: string; limit?: number }): Promise<JournalEntry[]> {
    await ensureJournalFeelingSchema();
    const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 200);
    const conditions = [eq(journalEntries.userId, userId)];
    if (opts?.from) conditions.push(sql`${journalEntries.entryDate} >= ${opts.from}`);
    if (opts?.to) conditions.push(sql`${journalEntries.entryDate} <= ${opts.to}`);
    if (opts?.q) {
      const q = `%${escapeLike(opts.q.trim().toLowerCase())}%`;
      conditions.push(sql`(lower(${journalEntries.title}) like ${q} escape '\\' or lower(${journalEntries.body}) like ${q} escape '\\')`);
    }
    const rows = await db.select().from(journalEntries)
      .where(and(...conditions))
      .orderBy(desc(journalEntries.entryDate), desc(journalEntries.updatedAt))
      .limit(limit);
    let entries = rows.map(toEntry);
    if (opts?.tag) {
      const tag = opts.tag.trim().toLowerCase();
      entries = entries.filter((e) => e.tags.includes(tag));
    }
    return entries;
  }

  async get(userId: string, id: string): Promise<JournalEntry> {
    await ensureJournalFeelingSchema();
    const [row] = await db.select().from(journalEntries).where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id))).limit(1);
    if (!row) throw new NotFoundError("Journal entry not found.");
    return toEntry(row);
  }

  async create(userId: string, input: CreateJournalEntryInput): Promise<JournalEntry> {
    await ensureJournalFeelingSchema();
    const now = new Date();
    const [row] = await db.insert(journalEntries).values({
      id: ulid(),
      userId,
      entryDate: input.entryDate,
      title: input.title?.trim() || null,
      body: input.body.trim(),
      feeling: input.feeling ?? null,
      tags: normalizeJournalTags(input.tags ?? []),
      source: "manual",
      sourceWeekStart: null,
      createdAt: now,
      updatedAt: now,
    }).returning();
    await this.checkInLinkedJournalHabit(userId, input.entryDate);
    return toEntry(row!);
  }

  async update(userId: string, id: string, patch: UpdateJournalEntryInput): Promise<JournalEntry> {
    await this.get(userId, id);
    const now = new Date();
    const values: Record<string, unknown> = { updatedAt: now };
    if (patch.entryDate !== undefined) values.entryDate = patch.entryDate;
    if (patch.title !== undefined) values.title = patch.title?.trim() || null;
    if (patch.body !== undefined) values.body = patch.body.trim();
    if (patch.feeling !== undefined) values.feeling = patch.feeling;
    if (patch.tags !== undefined) values.tags = normalizeJournalTags(patch.tags);
    await db.update(journalEntries).set(values).where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)));
    const saved = await this.get(userId, id);
    await this.checkInLinkedJournalHabit(userId, saved.entryDate);
    return saved;
  }

  async delete(userId: string, id: string): Promise<void> {
    const res = await db.delete(journalEntries).where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id))).returning({ id: journalEntries.id });
    if (!res[0]) throw new NotFoundError("Journal entry not found.");
  }

  async importFromWeeklyReview(userId: string, weekStartInput: string): Promise<JournalEntry> {
    const weekStart = weekStartFor(weekStartInput);
    const [review] = await db.select().from(weeklyReviews).where(and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.weekStart, weekStart))).limit(1);
    const note = review?.note?.trim();
    if (!note) throw new ValidationError("No weekly reflection found for that week.");

    // Idempotent-ish: if an import for same week exists, return it.
    const [existing] = await db.select().from(journalEntries).where(
      and(eq(journalEntries.userId, userId), eq(journalEntries.source, "weekly_review"), eq(journalEntries.sourceWeekStart, weekStart))
    ).limit(1);
    if (existing) return toEntry(existing);

    const now = new Date();
    const [row] = await db.insert(journalEntries).values({
      id: ulid(),
      userId,
      entryDate: weekStart,
      title: `Weekly reflection (${weekStart})`,
      body: note,
      tags: ["weekly-review"],
      source: "weekly_review",
      sourceWeekStart: weekStart,
      createdAt: now,
      updatedAt: now,
    }).returning();
    await this.checkInLinkedJournalHabit(userId, weekStart);
    return toEntry(row!);
  }
}

export const journalRepository = new JournalRepository();
