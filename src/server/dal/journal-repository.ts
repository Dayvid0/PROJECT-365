import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import {
  JOURNAL_DEFAULT_PROMPTS,
  JOURNAL_FEELINGS,
  JOURNAL_INFLUENCES,
  JOURNAL_PROMPT_CATEGORIES,
  type JournalArchiveFilters,
  type JournalArchiveResult,
  type JournalEntry,
  type JournalEntryDetails,
  type JournalEntryPreview,
  type JournalEntryVersion,
  type JournalExcludedSealedLetter,
  type JournalExportResult,
  type JournalFacets,
  type JournalFeeling,
  type JournalHeatmapDay,
  type JournalInfluence,
  type JournalInsight,
  type JournalLetterMetadata,
  type JournalMonthSummary,
  type JournalOnThisDayPreview,
  type JournalPrompt,
  type JournalPromptList,
  type JournalSettings,
  type JournalSettingsPatch,
  type JournalTodayGoalItem,
  type JournalTodaySnapshot,
  type JournalWeeklyMoodBar,
  type JournalYearSummary,
} from "@/domain/journal";
import {
  buildHighlightSegments,
  computeAnxiousTimeOfMonth,
  computeHabitMoodCorrelation,
  computeJournalStreaks,
  countWords,
  deriveJournalPreview,
  deriveJournalTitle,
  heatmapLevelForWords,
  normalizeJournalTags,
  resolveEntryFeelings,
  stripMarkdownToPlain,
} from "@/domain/journal-utils";
import { localDateForInstant } from "@/domain/schedule";
import { weekStartFor } from "@/domain/weekly-review";
import type { CreateJournalEntryInput, UpdateJournalEntryInput } from "@/domain/validation";
import {
  ensureJournalSettingsRow,
  getJournalSettingsRow,
} from "@/server/journal/pin-lock";
import { db } from "@/server/db";
import {
  focusSessions,
  goalProgressEntries,
  goals,
  habitLogs,
  habits,
  journalAttachments,
  journalEntries,
  journalEntryVersions,
  journalPinnedPrompts,
  journalPrompts,
  journalSettings,
  journalStreakFreezes,
  tasks,
  userPreferences,
  users,
  weeklyReviews,
  type JournalEntryRow,
  type JournalSettingsRow,
} from "@/server/db/schema";
import { NotFoundError, ValidationError, VersionConflictError } from "./errors";
import { evaluateHabitsAchievements } from "./achievement-repository";
import { applyResolveTransitions, captureDayStatus } from "./resolve-repository";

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

const DAY_MS = 86_400_000;
const TRASH_RETENTION_MS = 30 * DAY_MS;
const INSIGHTS_CACHE_TTL_MS = 60 * 60_000;
const DISMISSED_INSIGHT_WINDOW_MS = 30 * DAY_MS;
const VERSION_SNAPSHOT_INTERVAL_MS = 10 * 60_000;
const MAX_VERSIONS_PER_ENTRY = 20;
const MAX_ARCHIVE_LIMIT = 20;

const insightsCache = new Map<string, { expiresAt: number; insights: JournalInsight[] }>();

/** Invalidate the in-memory journal insights cache (on writes/dismissals). */
export function invalidateJournalInsightsCache(userId?: string): void {
  if (userId) insightsCache.delete(userId);
  else insightsCache.clear();
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function safeTimezone(value: string | null | undefined): string | null {
  const candidate = value?.trim();
  if (!candidate) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return null;
  }
}

function resolveRowFeelings(row: {
  feelings?: string[] | null;
  feeling?: string | null;
}): JournalFeeling[] {
  return resolveEntryFeelings(row.feelings ?? [], row.feeling ?? null);
}

function isRowLocked(row: { unlockAt?: Date | null }, now: number = Date.now()): boolean {
  return row.unlockAt != null && row.unlockAt.getTime() > now;
}

function computeRowBodyPlain(row: { body?: string | null; bodyPlain?: string | null }): string {
  if (row.bodyPlain != null) return row.bodyPlain;
  return stripMarkdownToPlain(row.body ?? "");
}

function computeRowWordCount(row: { wordCount?: number | null }, bodyPlain: string): number {
  if (typeof row.wordCount === "number" && row.wordCount > 0) return row.wordCount;
  return countWords(bodyPlain);
}

function computeVisibleRowWordCount(
  row: {
    wordCount?: number | null;
    body?: string | null;
    bodyPlain?: string | null;
    unlockAt?: Date | null;
  },
  nowMs: number,
): number {
  if (isRowLocked(row, nowMs)) return 0;
  return computeRowWordCount(row, computeRowBodyPlain(row));
}

function toEntry(row: JournalEntryRow): JournalEntry {
  const feelings = resolveRowFeelings(row);
  const isLocked = isRowLocked(row);
  const bodyPlain = computeRowBodyPlain(row);
  const wordCount = isLocked ? 0 : computeRowWordCount(row, bodyPlain);
  const preview = isLocked ? "" : deriveJournalPreview(bodyPlain);
  return {
    id: row.id,
    userId: row.userId,
    entryDate: row.entryDate,
    title: row.title ?? null,
    body: isLocked ? "" : row.body,
    feeling: row.feeling ?? feelings[0] ?? null,
    tags: (row.tags ?? []) as string[],
    source: row.source,
    sourceWeekStart: row.sourceWeekStart ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    bodyPlain: isLocked ? "" : bodyPlain,
    wordCount,
    feelings,
    feelingIntensity: row.feelingIntensity ?? null,
    energy: row.energy ?? null,
    influences: (row.influences ?? []) as JournalInfluence[],
    linkedGoalId: row.linkedGoalId ?? null,
    linkedHabitId: row.linkedHabitId ?? null,
    isStarred: row.isStarred ?? false,
    isOneLine: row.isOneLine ?? false,
    isDraft: row.isDraft ?? false,
    unlockAt: row.unlockAt ? row.unlockAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    version: row.version ?? 1,
    isLocked,
    preview,
  };
}

function resolveWriteFeelings(input: {
  feeling?: JournalFeeling | null;
  feelings?: JournalFeeling[];
}): { feelings: JournalFeeling[]; feeling: JournalFeeling | null } {
  const hasFeelings = input.feelings !== undefined;
  const resolved = resolveEntryFeelings(input.feelings ?? [], input.feeling ?? null);
  const feeling = hasFeelings ? (resolved[0] ?? null) : (input.feeling ?? null);
  return { feelings: resolved, feeling };
}

function averageOrNull(values: number[]): number | null {
  if (!values.length) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

function dominantFeelingFromCounts(
  counts: Map<JournalFeeling, number>,
): JournalFeeling | null {
  let best: JournalFeeling | null = null;
  let bestCount = 0;
  for (const feeling of JOURNAL_FEELINGS) {
    const count = counts.get(feeling) ?? 0;
    if (count > bestCount) {
      best = feeling;
      bestCount = count;
    }
  }
  return best;
}

function topTagsFromCounts(counts: Map<string, number>, limit: number): string[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag);
}

function isPositiveMood(feelings: readonly JournalFeeling[]): boolean {
  const positive = feelings.some(
    (feeling) => feeling === "calm" || feeling === "grateful" || feeling === "hopeful",
  );
  return positive && !feelings.includes("anxious");
}

function dateTimeBoundsForLocalDate(dateKey: string): { from: Date; to: Date } {
  const center = Date.parse(`${dateKey}T12:00:00Z`);
  return {
    from: new Date(center - 2 * DAY_MS),
    to: new Date(center + 2 * DAY_MS),
  };
}

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      o?: unknown;
    };
    if (typeof parsed.o !== "number" || !Number.isFinite(parsed.o) || parsed.o < 0) return 0;
    return Math.floor(parsed.o);
  } catch {
    return 0;
  }
}

function normalizeTagFilter(tags: string[] | undefined): string[] {
  return (tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean);
}

type ArchiveRow = {
  id: string;
  entryDate: string;
  title: string | null;
  bodyPlain: string | null;
  wordCount: number;
  feeling: string | null;
  feelings: string[] | null;
  feelingIntensity: number | null;
  energy: number | null;
  influences: string[] | null;
  tags: string[] | null;
  isStarred: boolean;
  isOneLine: boolean;
  isDraft: boolean;
  unlockAt: Date | null;
  deletedAt: Date | null;
  source: "manual" | "weekly_review";
  sourceWeekStart: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function rowMatchesArchiveFilters(
  row: ArchiveRow,
  filters: JournalArchiveFilters,
  skip?: "feelings" | "tags" | "influences",
  now: number = Date.now(),
): boolean {
  if ((row.deletedAt != null) !== Boolean(filters.trash)) return false;
  if (filters.includeLocked === false && isRowLocked(row, now)) return false;
  if (filters.month && !row.entryDate.startsWith(`${filters.month}-`)) return false;
  if (filters.date && row.entryDate !== filters.date) return false;
  if (filters.from && row.entryDate < filters.from) return false;
  if (filters.to && row.entryDate > filters.to) return false;
  if (filters.starred !== undefined && row.isStarred !== filters.starred) return false;
  if (skip !== "feelings" && filters.feelings?.length) {
    const feelings = resolveRowFeelings(row);
    if (!filters.feelings.some((feeling) => feelings.includes(feeling))) return false;
  }
  if (skip !== "tags" && filters.tags?.length) {
    const tags = ((row.tags ?? []) as string[]).map((tag) => tag.toLowerCase());
    const wanted = normalizeTagFilter(filters.tags);
    if (!wanted.some((tag) => tags.includes(tag))) return false;
  }
  if (skip !== "influences" && filters.influences?.length) {
    const influences = ((row.influences ?? []) as string[]).map((value) => value.toLowerCase());
    if (!filters.influences.some((influence) => influences.includes(influence))) return false;
  }
  if (filters.q?.trim()) {
    const needle = filters.q.trim().toLowerCase();
    const titleMatches = (row.title ?? "").toLowerCase().includes(needle);
    const bodyMatches = isRowLocked(row, now)
      ? false
      : (row.bodyPlain ?? "").toLowerCase().includes(needle);
    if (!titleMatches && !bodyMatches) return false;
  }
  return true;
}

function archiveSearchScore(row: ArchiveRow, q: string, now: number = Date.now()): number {
  const needle = q.trim().toLowerCase();
  if (!needle) return 0;
  const title = (row.title ?? "").toLowerCase();
  const titleMatches = title.split(needle).length - 1;
  if (isRowLocked(row, now)) return titleMatches > 0 ? 1000 + titleMatches : 0;
  const body = (row.bodyPlain ?? "").toLowerCase();
  const bodyMatches = body.split(needle).length - 1;
  const total = titleMatches + bodyMatches;
  if (total === 0) return 0;
  return (titleMatches > 0 ? 1000 : 0) + total;
}

function toPreview(row: ArchiveRow, q?: string, nowMs: number = Date.now()): JournalEntryPreview {
  const isLocked = isRowLocked(row, nowMs);
  const feelings = resolveRowFeelings(row);
  const bodyPlain = computeRowBodyPlain(row);
  const wordCount = isLocked ? 0 : computeRowWordCount(row, bodyPlain);
  const title = isLocked
    ? deriveJournalTitle(row.title, "", row.entryDate)
    : deriveJournalTitle(row.title, bodyPlain, row.entryDate);
  const preview = isLocked ? "" : deriveJournalPreview(bodyPlain);
  const query = q?.trim() ?? "";
  const highlightBase = isLocked ? (row.title ?? "") : bodyPlain || (row.title ?? "");
  const highlightSegments = query ? buildHighlightSegments(highlightBase, query) : undefined;
  return {
    id: row.id,
    entryDate: row.entryDate,
    title,
    preview,
    wordCount,
    feelings,
    feelingIntensity: row.feelingIntensity ?? null,
    energy: row.energy ?? null,
    tags: ((row.tags ?? []) as string[]),
    isStarred: row.isStarred ?? false,
    isOneLine: row.isOneLine ?? false,
    isDraft: row.isDraft ?? false,
    isLocked,
    unlockAt: row.unlockAt ? row.unlockAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    source: row.source,
    sourceWeekStart: row.sourceWeekStart ?? null,
    ...(highlightSegments ? { highlightSegments } : {}),
  };
}

const SETTINGS_DEFAULT_TIMEOUT_MINUTES = 5;
const SETTINGS_DEFAULT_FREEZES_PER_MONTH = 2;
const REMINDER_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function clampLockTimeoutMinutes(value: number): number {
  return Math.min(240, Math.max(1, Math.round(value)));
}

function toSettings(row: JournalSettingsRow): JournalSettings {
  const dismissed =
    row.dismissedInsights && typeof row.dismissedInsights === "object"
      ? row.dismissedInsights
      : {};
  return {
    userId: row.userId,
    hasPin: Boolean(row.pinHash),
    pinFailedAttempts: row.pinFailedAttempts ?? 0,
    pinLockedUntil: row.pinLockedUntil ? row.pinLockedUntil.toISOString() : null,
    lockTimeoutMinutes: clampLockTimeoutMinutes(
      typeof row.lockTimeoutMinutes === "number" && Number.isFinite(row.lockTimeoutMinutes)
        ? row.lockTimeoutMinutes
        : SETTINGS_DEFAULT_TIMEOUT_MINUTES,
    ),
    blurPreviews: row.blurPreviews ?? false,
    reminderTime: row.reminderTime ?? null,
    reminderEnabled: row.reminderEnabled ?? false,
    timezone: row.timezone ?? null,
    freezesPerMonth:
      typeof row.freezesPerMonth === "number" && Number.isFinite(row.freezesPerMonth)
        ? row.freezesPerMonth
        : SETTINGS_DEFAULT_FREEZES_PER_MONTH,
    shareStreakOnly: row.shareStreakOnly ?? false,
    dismissedInsights: dismissed,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function resolveUserTimezone(
  userId: string,
  settingsRow: JournalSettingsRow | null,
): Promise<string> {
  const fromSettings = safeTimezone(settingsRow?.timezone);
  if (fromSettings) return fromSettings;
  const [row] = await db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return safeTimezone(row?.timezone) ?? "UTC";
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function comparePrompts(a: JournalPrompt, b: JournalPrompt): number {
  const categoryOrder = (category: JournalPrompt["category"]): number => {
    const index = JOURNAL_PROMPT_CATEGORIES.indexOf(category);
    return index < 0 ? JOURNAL_PROMPT_CATEGORIES.length : index;
  };
  return (
    categoryOrder(a.category) - categoryOrder(b.category) ||
    a.id.localeCompare(b.id, undefined, { numeric: true })
  );
}

function parseDateKeyParts(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function dateKeyFromUtc(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(
    day,
  ).padStart(2, "0")}`;
}

function normalizePromptRows(
  rows: ReadonlyArray<{ id: string; category: string; text: string }>,
): JournalPrompt[] {
  const validCategories = new Set<string>(JOURNAL_PROMPT_CATEGORIES);
  const out: JournalPrompt[] = [];
  for (const row of rows) {
    if (!validCategories.has(row.category)) continue;
    out.push({
      id: row.id,
      category: row.category as JournalPrompt["category"],
      text: row.text,
    });
  }
  return out;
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
      // RESOLVE: journal-linked completions route through the shared reward
      // service in one transaction with the habit-log write.
      await db.transaction(async (tx) => {
        const before = await captureDayStatus(tx, userId, habitId, entryDate);
        await tx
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
        await applyResolveTransitions(tx, userId, [
          { habitId, date: entryDate, before, source: "journal" },
        ]);
        // Achievements are evaluated in the same transaction as the journal
        // linked check-in (idempotent; records are permanent).
        await evaluateHabitsAchievements(tx, userId, [habitId]);
      });
    } catch (error) {
      console.warn("[journal] Linked habit check-in unavailable:", error instanceof Error ? error.name : "unknown");
    }
  }

  private async getRow(
    userId: string,
    id: string,
    opts?: { includeDeleted?: boolean },
  ): Promise<JournalEntryRow> {
    await ensureJournalFeelingSchema();
    const conditions = [eq(journalEntries.userId, userId), eq(journalEntries.id, id)];
    if (!opts?.includeDeleted) conditions.push(isNull(journalEntries.deletedAt));
    const [row] = await db
      .select()
      .from(journalEntries)
      .where(and(...conditions))
      .limit(1);
    if (!row) throw new NotFoundError("Journal entry not found.");
    return row;
  }

  private async saveVersionSnapshot(
    userId: string,
    entryId: string,
    version: number,
    title: string | null,
    body: string,
    now: Date,
    force: boolean,
  ): Promise<void> {
    const [latest] = await db
      .select({ savedAt: journalEntryVersions.savedAt })
      .from(journalEntryVersions)
      .where(
        and(
          eq(journalEntryVersions.userId, userId),
          eq(journalEntryVersions.entryId, entryId),
        ),
      )
      .orderBy(desc(journalEntryVersions.savedAt), desc(journalEntryVersions.version))
      .limit(1);
    const shouldSave =
      force ||
      !latest ||
      now.getTime() - latest.savedAt.getTime() > VERSION_SNAPSHOT_INTERVAL_MS;
    if (!shouldSave) return;
    await db.insert(journalEntryVersions).values({
      id: ulid(),
      entryId,
      userId,
      version,
      title: title ?? null,
      body,
      savedAt: now,
    });
    const rows = await db
      .select({ id: journalEntryVersions.id })
      .from(journalEntryVersions)
      .where(
        and(
          eq(journalEntryVersions.userId, userId),
          eq(journalEntryVersions.entryId, entryId),
        ),
      )
      .orderBy(desc(journalEntryVersions.savedAt), desc(journalEntryVersions.version));
    if (rows.length > MAX_VERSIONS_PER_ENTRY) {
      const staleIds = rows.slice(MAX_VERSIONS_PER_ENTRY).map((row) => row.id);
      await db
        .delete(journalEntryVersions)
        .where(
          and(
            eq(journalEntryVersions.userId, userId),
            inArray(journalEntryVersions.id, staleIds),
          ),
        );
    }
  }

  async list(
    userId: string,
    opts?: {
      q?: string;
      tag?: string;
      from?: string;
      to?: string;
      limit?: number;
      trash?: boolean;
    },
  ): Promise<JournalEntry[]> {
    await ensureJournalFeelingSchema();
    const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 200);
    const conditions = [eq(journalEntries.userId, userId)];
    conditions.push(
      opts?.trash ? isNotNull(journalEntries.deletedAt) : isNull(journalEntries.deletedAt),
    );
    if (opts?.from) conditions.push(sql`${journalEntries.entryDate} >= ${opts.from}`);
    if (opts?.to) conditions.push(sql`${journalEntries.entryDate} <= ${opts.to}`);
    if (opts?.q) {
      const q = `%${escapeLike(opts.q.trim().toLowerCase())}%`;
      const nowMs = Date.now();
      conditions.push(
        sql`(lower(${journalEntries.title}) like ${q} escape '\\' or ((${journalEntries.unlockAt} is null or ${journalEntries.unlockAt} <= ${nowMs}) and lower(${journalEntries.body}) like ${q} escape '\\'))`,
      );
    }
    const rows = await db
      .select()
      .from(journalEntries)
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
    return toEntry(await this.getRow(userId, id));
  }

  async create(userId: string, input: CreateJournalEntryInput): Promise<JournalEntry> {
    await ensureJournalFeelingSchema();
    const now = new Date();
    const body = input.body.trim();
    const bodyPlain = stripMarkdownToPlain(body);
    const wordCount = countWords(bodyPlain);
    const { feelings, feeling } = resolveWriteFeelings(input);
    const isDraft = input.isDraft ?? false;
    const unlockAt = input.unlockAt ? new Date(input.unlockAt) : null;
    const [row] = await db
      .insert(journalEntries)
      .values({
        id: ulid(),
        userId,
        entryDate: input.entryDate,
        title: input.title?.trim() || null,
        body,
        bodyPlain,
        wordCount,
        feeling,
        feelings,
        feelingIntensity: input.feelingIntensity ?? null,
        energy: input.energy ?? null,
        influences: input.influences ?? [],
        linkedGoalId: input.linkedGoalId ?? null,
        linkedHabitId: input.linkedHabitId ?? null,
        isStarred: input.isStarred ?? false,
        isOneLine: input.isOneLine ?? false,
        isDraft,
        unlockAt,
        deletedAt: null,
        version: 1,
        tags: normalizeJournalTags(input.tags ?? []),
        source: "manual",
        sourceWeekStart: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    // Drafts never write version history: autosave would otherwise spam a
    // snapshot per edit. History starts at publish (`isDraft: false`).
    if (!isDraft) {
      await this.saveVersionSnapshot(
        userId,
        row!.id,
        1,
        row!.title,
        row!.body,
        now,
        true,
      );
    }
    invalidateJournalInsightsCache(userId);
    if (input.markJournalDone !== false && !isDraft) {
      await this.checkInLinkedJournalHabit(userId, input.entryDate);
    }
    return toEntry(row!);
  }

  async update(
    userId: string,
    id: string,
    patch: UpdateJournalEntryInput,
  ): Promise<JournalEntry> {
    const existingRow = await this.getRow(userId, id);
    const existing = toEntry(existingRow);
    // Safety invariant (defense in depth): a draft autosave payload must never be
    // able to turn an already-published entry back into a draft. Explicit
    // publish/update flows (`isDraft: false`) are unaffected.
    if (patch.isDraft === true && existingRow.isDraft === false) {
      throw new ValidationError(
        "Published journal entries cannot be turned back into drafts.",
      );
    }
    if (patch.version !== undefined && patch.version !== existing.version) {
      throw new VersionConflictError(existing);
    }
    // Drafts keep a stable version across autosaves, so `version` alone cannot
    // detect a second device updating the same draft. When the client sends the
    // `updatedAt` it last saw, reject the stale write instead of silently
    // overwriting newer draft text.
    if (patch.baseUpdatedAt !== undefined) {
      const baseMs = new Date(patch.baseUpdatedAt).getTime();
      if (baseMs !== existingRow.updatedAt.getTime()) {
        throw new VersionConflictError(existing);
      }
    }
    const now = new Date();
    // A sealed letter is immutable until it opens: only the dedicated
    // reschedule operation and delete may modify it.
    if (isRowLocked(existingRow, now.getTime())) {
      throw new ValidationError(
        "This letter is sealed. Only rescheduling its open date or deleting it is allowed.",
      );
    }
    const values: Record<string, unknown> = { updatedAt: now };
    if (patch.entryDate !== undefined) values.entryDate = patch.entryDate;
    if (patch.title !== undefined) values.title = patch.title?.trim() || null;
    if (patch.body !== undefined) {
      const body = patch.body.trim();
      const bodyPlain = stripMarkdownToPlain(body);
      values.body = body;
      values.bodyPlain = bodyPlain;
      values.wordCount = countWords(bodyPlain);
    }
    if (patch.feelings !== undefined) {
      const resolved = resolveEntryFeelings(patch.feelings, patch.feeling ?? null);
      values.feelings = resolved;
      values.feeling = resolved[0] ?? null;
    } else if (patch.feeling !== undefined) {
      const feeling = patch.feeling ?? null;
      values.feeling = feeling;
      values.feelings = feeling ? [feeling] : [];
    }
    if (patch.tags !== undefined) values.tags = normalizeJournalTags(patch.tags);
    if (patch.feelingIntensity !== undefined) values.feelingIntensity = patch.feelingIntensity;
    if (patch.energy !== undefined) values.energy = patch.energy;
    if (patch.influences !== undefined) values.influences = patch.influences;
    if (patch.linkedGoalId !== undefined) values.linkedGoalId = patch.linkedGoalId;
    if (patch.linkedHabitId !== undefined) values.linkedHabitId = patch.linkedHabitId;
    if (patch.isStarred !== undefined) values.isStarred = patch.isStarred;
    if (patch.isOneLine !== undefined) values.isOneLine = patch.isOneLine;
    if (patch.isDraft !== undefined) values.isDraft = patch.isDraft;
    if (patch.unlockAt !== undefined) {
      values.unlockAt = patch.unlockAt ? new Date(patch.unlockAt) : null;
    }
    const nextIsDraft = patch.isDraft ?? existing.isDraft ?? false;
    // Draft autosaves never bump the version: OCC still works because the
    // version stays stable and any concurrent publish bumps it out from under
    // the autosave (which then gets a 409 and stops). Published writes keep the
    // existing increment so history stays linear.
    let nextVersion = existing.version ?? 1;
    if (!nextIsDraft) {
      nextVersion = nextVersion + 1;
      values.version = nextVersion;
    }
    await db
      .update(journalEntries)
      .set(values)
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)));
    const savedRow = await this.getRow(userId, id);
    // Draft→draft updates never create a version-history snapshot (autosave
    // must not spam history). Publishing (draft→published) still snapshots.
    const skipDraftSnapshot = existingRow.isDraft === true && nextIsDraft === true;
    if (!skipDraftSnapshot) {
      await this.saveVersionSnapshot(
        userId,
        id,
        nextVersion,
        savedRow.title,
        savedRow.body,
        now,
        !nextIsDraft,
      );
    }
    invalidateJournalInsightsCache(userId);
    if (patch.markJournalDone !== false && !savedRow.isDraft) {
      await this.checkInLinkedJournalHabit(userId, savedRow.entryDate);
    }
    return toEntry(savedRow);
  }

  async delete(userId: string, id: string): Promise<void> {
    await this.softDelete(userId, id);
  }

  async softDelete(userId: string, id: string): Promise<void> {
    await ensureJournalFeelingSchema();
    const [row] = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)))
      .limit(1);
    if (!row) throw new NotFoundError("Journal entry not found.");
    const now = new Date();
    await db
      .update(journalEntries)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)));
    invalidateJournalInsightsCache(userId);
  }

  async restore(userId: string, id: string): Promise<JournalEntry> {
    const row = await this.getRow(userId, id, { includeDeleted: true });
    const now = new Date();
    await db
      .update(journalEntries)
      .set({ deletedAt: null, updatedAt: now })
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, row.id)));
    invalidateJournalInsightsCache(userId);
    return toEntry(await this.getRow(userId, id));
  }

  async hardDelete(userId: string, id: string): Promise<void> {
    await ensureJournalFeelingSchema();
    const [row] = await db
      .select({ id: journalEntries.id, deletedAt: journalEntries.deletedAt })
      .from(journalEntries)
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)))
      .limit(1);
    if (!row) throw new NotFoundError("Journal entry not found.");
    if (row.deletedAt == null) {
      throw new ValidationError("Only trashed entries can be permanently deleted.");
    }
    await db
      .delete(journalEntryVersions)
      .where(
        and(
          eq(journalEntryVersions.userId, userId),
          eq(journalEntryVersions.entryId, id),
        ),
      );
    await db
      .delete(journalAttachments)
      .where(
        and(eq(journalAttachments.userId, userId), eq(journalAttachments.entryId, id)),
      );
    await db
      .delete(journalEntries)
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)));
    invalidateJournalInsightsCache(userId);
  }

  async purgeExpiredTrash(userId: string, now: Date = new Date()): Promise<number> {
    await ensureJournalFeelingSchema();
    const cutoff = new Date(now.getTime() - TRASH_RETENTION_MS);
    const stale = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          isNotNull(journalEntries.deletedAt),
          lte(journalEntries.deletedAt, cutoff),
        ),
      );
    if (!stale.length) return 0;
    const ids = stale.map((row) => row.id);
    await db
      .delete(journalEntryVersions)
      .where(
        and(
          eq(journalEntryVersions.userId, userId),
          inArray(journalEntryVersions.entryId, ids),
        ),
      );
    await db
      .delete(journalAttachments)
      .where(
        and(
          eq(journalAttachments.userId, userId),
          inArray(journalAttachments.entryId, ids),
        ),
      );
    await db
      .delete(journalEntries)
      .where(and(eq(journalEntries.userId, userId), inArray(journalEntries.id, ids)));
    invalidateJournalInsightsCache(userId);
    return ids.length;
  }

  async restoreVersion(
    userId: string,
    entryId: string,
    versionId: string,
  ): Promise<JournalEntry> {
    const row = await this.getRow(userId, entryId);
    const now = new Date();
    if (isRowLocked(row, now.getTime())) {
      throw new ValidationError(
        "This letter is sealed. Versions cannot be restored until it opens.",
      );
    }
    const [version] = await db
      .select()
      .from(journalEntryVersions)
      .where(
        and(
          eq(journalEntryVersions.id, versionId),
          eq(journalEntryVersions.entryId, entryId),
          eq(journalEntryVersions.userId, userId),
        ),
      )
      .limit(1);
    if (!version) throw new NotFoundError("Journal version not found.");
    const body = version.body;
    const bodyPlain = stripMarkdownToPlain(body);
    const currentVersion = row.version ?? 1;
    const nextVersion = row.isDraft ? currentVersion : currentVersion + 1;
    const values: Record<string, unknown> = {
      title: version.title ?? null,
      body,
      bodyPlain,
      wordCount: countWords(bodyPlain),
      updatedAt: now,
    };
    if (!row.isDraft) values.version = nextVersion;
    await db
      .update(journalEntries)
      .set(values)
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, entryId)));
    await this.saveVersionSnapshot(
      userId,
      entryId,
      nextVersion,
      version.title,
      body,
      now,
      !row.isDraft,
    );
    invalidateJournalInsightsCache(userId);
    return this.get(userId, entryId);
  }

  async getWithDetails(userId: string, id: string): Promise<JournalEntryDetails> {
    const row = await this.getRow(userId, id);
    const entry = toEntry(row);
    const locked = entry.isLocked === true;
    const versionRows = await db
      .select()
      .from(journalEntryVersions)
      .where(
        and(
          eq(journalEntryVersions.userId, userId),
          eq(journalEntryVersions.entryId, id),
        ),
      )
      .orderBy(desc(journalEntryVersions.version), desc(journalEntryVersions.savedAt));
    const versions: JournalEntryVersion[] = versionRows.map((version) => ({
      id: version.id,
      entryId: version.entryId,
      userId: version.userId,
      version: version.version,
      title: version.title ?? null,
      body: locked ? "" : version.body,
      savedAt: version.savedAt.toISOString(),
    }));
    const attachmentRows = await db
      .select()
      .from(journalAttachments)
      .where(
        and(eq(journalAttachments.userId, userId), eq(journalAttachments.entryId, id)),
      )
      .orderBy(desc(journalAttachments.createdAt));
    const attachments = attachmentRows.map((attachment) => ({
      id: attachment.id,
      entryId: attachment.entryId,
      userId: attachment.userId,
      storagePath: attachment.storagePath,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      createdAt: attachment.createdAt.toISOString(),
    }));
    return { entry, versions, attachments };
  }

  /** Metadata-only list of currently sealed letters, never a body or preview. */
  async listSealedLetters(
    userId: string,
    now: Date = new Date(),
  ): Promise<JournalLetterMetadata[]> {
    await ensureJournalFeelingSchema();
    const rows = await db
      .select({
        id: journalEntries.id,
        title: journalEntries.title,
        entryDate: journalEntries.entryDate,
        unlockAt: journalEntries.unlockAt,
        isDraft: journalEntries.isDraft,
      })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          isNull(journalEntries.deletedAt),
          isNotNull(journalEntries.unlockAt),
          gt(journalEntries.unlockAt, now),
        ),
      )
      .orderBy(asc(journalEntries.unlockAt), asc(journalEntries.id));
    return rows
      .filter((row): row is typeof row & { unlockAt: Date } => row.unlockAt != null)
      .map((row) => ({
        id: row.id,
        title: row.title ?? null,
        entryDate: row.entryDate,
        unlockAt: row.unlockAt.toISOString(),
        isDraft: row.isDraft ?? false,
      }));
  }

  /**
   * Metadata-only list of letters whose open instant has passed and that have
   * not been edited since opening. `updatedAt < unlockAt` is the existing-data
   * proxy for "not edited since opening" (no schema change).
   */
  async listDueLetters(
    userId: string,
    now: Date = new Date(),
  ): Promise<JournalLetterMetadata[]> {
    await ensureJournalFeelingSchema();
    const rows = await db
      .select({
        id: journalEntries.id,
        title: journalEntries.title,
        entryDate: journalEntries.entryDate,
        unlockAt: journalEntries.unlockAt,
        isDraft: journalEntries.isDraft,
      })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          isNull(journalEntries.deletedAt),
          isNotNull(journalEntries.unlockAt),
          lte(journalEntries.unlockAt, now),
          sql`${journalEntries.updatedAt} < ${journalEntries.unlockAt}`,
        ),
      )
      .orderBy(asc(journalEntries.unlockAt), asc(journalEntries.id));
    return rows
      .filter((row): row is typeof row & { unlockAt: Date } => row.unlockAt != null)
      .map((row) => ({
        id: row.id,
        title: row.title ?? null,
        entryDate: row.entryDate,
        unlockAt: row.unlockAt.toISOString(),
        isDraft: row.isDraft ?? false,
      }));
  }

  /**
   * Date-only reschedule for a currently sealed letter. Updates ONLY `unlockAt`
   * and `updated_at`; body, title, tags, version, and history stay untouched.
   */
  async rescheduleSealedLetter(
    userId: string,
    id: string,
    unlockAt: string,
    now: Date = new Date(),
  ): Promise<JournalLetterMetadata> {
    await ensureJournalFeelingSchema();
    const row = await this.getRow(userId, id);
    if (!isRowLocked(row, now.getTime())) {
      throw new ValidationError("Only sealed letters can be rescheduled.");
    }
    const nextUnlockAt = new Date(unlockAt);
    if (Number.isNaN(nextUnlockAt.getTime())) {
      throw new ValidationError("Choose a valid future date for this letter.");
    }
    if (nextUnlockAt.getTime() <= now.getTime()) {
      throw new ValidationError("Choose a future date for this letter.");
    }
    await db
      .update(journalEntries)
      .set({ unlockAt: nextUnlockAt, updatedAt: now })
      .where(and(eq(journalEntries.userId, userId), eq(journalEntries.id, id)));
    return {
      id: row.id,
      title: row.title ?? null,
      entryDate: row.entryDate,
      unlockAt: nextUnlockAt.toISOString(),
      isDraft: row.isDraft ?? false,
    };
  }

  async importFromWeeklyReview(
    userId: string,
    weekStartInput: string,
    snapshotInput?: string,
  ): Promise<JournalEntry> {
    const result = await this.importFromWeeklyReviewResult(
      userId,
      weekStartInput,
      snapshotInput,
    );
    return result.entry;
  }

  /**
   * Import a weekly review as a frozen journal entry. Duplicate-first: an
   * active import for the same user + week is returned unchanged (never
   * overwritten), even when a different snapshot is supplied. When no snapshot
   * is supplied, legacy note-only imports still read the stored reflection.
   * Weekly-review data is read-only here and is never saved or updated.
   */
  async importFromWeeklyReviewResult(
    userId: string,
    weekStartInput: string,
    snapshotInput?: string,
  ): Promise<{ entry: JournalEntry; alreadyImported: boolean }> {
    await ensureJournalFeelingSchema();
    const weekStart = weekStartFor(weekStartInput);

    const [existing] = await db
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          eq(journalEntries.source, "weekly_review"),
          eq(journalEntries.sourceWeekStart, weekStart),
          isNull(journalEntries.deletedAt),
        ),
      )
      .limit(1);
    if (existing) {
      return { entry: toEntry(existing), alreadyImported: true };
    }

    let body: string;
    if (snapshotInput !== undefined) {
      if (snapshotInput.trim().length === 0) {
        throw new ValidationError("Weekly review snapshot cannot be empty.");
      }
      if (snapshotInput.length > 50000) {
        throw new ValidationError("Weekly review snapshot is too long.");
      }
      body = snapshotInput;
    } else {
      const [review] = await db
        .select()
        .from(weeklyReviews)
        .where(
          and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.weekStart, weekStart)),
        )
        .limit(1);
      const note = review?.note?.trim();
      if (!note) throw new ValidationError("No weekly reflection found for that week.");
      body = note;
    }

    const now = new Date();
    const bodyPlain = stripMarkdownToPlain(body);
    const wordCount = countWords(bodyPlain);
    const [row] = await db
      .insert(journalEntries)
      .values({
        id: ulid(),
        userId,
        entryDate: weekStart,
        title: `Weekly reflection (${weekStart})`,
        body,
        bodyPlain,
        wordCount,
        tags: normalizeJournalTags(["weekly-review"]),
        source: "weekly_review",
        sourceWeekStart: weekStart,
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await this.saveVersionSnapshot(
      userId,
      row!.id,
      1,
      row!.title,
      row!.body,
      now,
      true,
    );
    invalidateJournalInsightsCache(userId);
    await this.checkInLinkedJournalHabit(userId, weekStart);
    return { entry: toEntry(row!), alreadyImported: false };
  }

  async getYearSummary(
    userId: string,
    year: number,
    now: Date = new Date(),
  ): Promise<JournalYearSummary> {
    await ensureJournalFeelingSchema();
    const nowMs = now.getTime();
    const safeYear = Number.isFinite(year) ? Math.trunc(year) : now.getUTCFullYear();

    const [settingsRow, preferenceRows] = await Promise.all([
      getJournalSettingsRow(userId),
      db
        .select({ journalHabitId: userPreferences.journalHabitId })
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .limit(1),
    ]);
    const timezone = await resolveUserTimezone(userId, settingsRow);
    const todayLocal = localDateForInstant(now, timezone);
    const settings = settingsRow ? toSettings(settingsRow) : null;
    const freezesPerMonth = settings?.freezesPerMonth ?? SETTINGS_DEFAULT_FREEZES_PER_MONTH;

    // Compact projection only: entry bodies are never read for summaries.
    const entryRows = await db
      .select({
        id: journalEntries.id,
        entryDate: journalEntries.entryDate,
        title: journalEntries.title,
        bodyPlain: journalEntries.bodyPlain,
        wordCount: journalEntries.wordCount,
        feeling: journalEntries.feeling,
        feelings: journalEntries.feelings,
        energy: journalEntries.energy,
        tags: journalEntries.tags,
        isStarred: journalEntries.isStarred,
        isOneLine: journalEntries.isOneLine,
        isDraft: journalEntries.isDraft,
        unlockAt: journalEntries.unlockAt,
        deletedAt: journalEntries.deletedAt,
        createdAt: journalEntries.createdAt,
        updatedAt: journalEntries.updatedAt,
      })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          isNull(journalEntries.deletedAt),
          eq(journalEntries.isDraft, false),
        ),
      );

    const journalHabitId = preferenceRows[0]?.journalHabitId ?? null;
    let habitDates: string[] = [];
    if (journalHabitId) {
      const logRows = await db
        .select({ date: habitLogs.date })
        .from(habitLogs)
        .where(
          and(
            eq(habitLogs.userId, userId),
            eq(habitLogs.habitId, journalHabitId),
            eq(habitLogs.status, 1),
          ),
        );
      habitDates = logRows.map((row) => row.date);
    }

    const freezeRows = await db
      .select({ frozenDate: journalStreakFreezes.frozenDate })
      .from(journalStreakFreezes)
      .where(eq(journalStreakFreezes.userId, userId));
    const existingFrozenDates = freezeRows.map((row) => row.frozenDate);
    const streaks = computeJournalStreaks({
      entryDates: entryRows.map((row) => row.entryDate),
      habitDates,
      frozenDates: existingFrozenDates,
      todayLocal,
      freezesPerMonth,
    });

    if (streaks.autoFreezeDatesToCreate.length > 0) {
      await db
        .insert(journalStreakFreezes)
        .values(
          streaks.autoFreezeDatesToCreate.map((frozenDate) => ({
            id: ulid(),
            userId,
            frozenDate,
            createdAt: now,
          })),
        )
        .onConflictDoNothing();
    }
    const frozenDates = new Set([
      ...existingFrozenDates,
      ...streaks.autoFreezeDatesToCreate,
    ]);

    const yearPrefix = `${String(safeYear).padStart(4, "0")}-`;
    const yearEntries = entryRows.filter((row) => row.entryDate.startsWith(yearPrefix));

    const totalWords = yearEntries.reduce(
      (total, row) => total + computeVisibleRowWordCount(row, nowMs),
      0,
    );
    const activeDateSet = new Set(yearEntries.map((row) => row.entryDate));

    const yearFeelingCounts = new Map<JournalFeeling, number>();
    const yearEnergies: number[] = [];
    const dayStats = new Map<string, { words: number; count: number }>();
    for (const row of yearEntries) {
      const feelings = resolveRowFeelings(row);
      for (const feeling of feelings) {
        yearFeelingCounts.set(feeling, (yearFeelingCounts.get(feeling) ?? 0) + 1);
      }
      if (typeof row.energy === "number" && Number.isFinite(row.energy)) {
        yearEnergies.push(row.energy);
      }
      const words = computeVisibleRowWordCount(row, nowMs);
      const existing = dayStats.get(row.entryDate) ?? { words: 0, count: 0 };
      existing.words += words;
      existing.count += 1;
      dayStats.set(row.entryDate, existing);
    }

    const topFeelings = JOURNAL_FEELINGS.map((feeling) => ({
      feeling,
      count: yearFeelingCounts.get(feeling) ?? 0,
    }))
      .filter((entry) => entry.count > 0)
      .sort(
        (a, b) =>
          b.count - a.count ||
          JOURNAL_FEELINGS.indexOf(a.feeling) - JOURNAL_FEELINGS.indexOf(b.feeling),
      );

    const days: JournalHeatmapDay[] = [];
    const firstDay = Date.UTC(safeYear, 0, 1);
    const nextYearFirstDay = Date.UTC(safeYear + 1, 0, 1);
    for (let dayMs = firstDay; dayMs < nextYearFirstDay; dayMs += DAY_MS) {
      const date = new Date(dayMs);
      const dateKey = dateKeyFromUtc(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
      );
      const stats = dayStats.get(dateKey) ?? { words: 0, count: 0 };
      const day: JournalHeatmapDay = {
        date: dateKey,
        wordCount: stats.words,
        entryCount: stats.count,
        level: heatmapLevelForWords(stats.words),
      };
      if (frozenDates.has(dateKey)) day.isFrozen = true;
      days.push(day);
    }

    const months: JournalMonthSummary[] = [];
    for (let month = 1; month <= 12; month += 1) {
      const monthKey = `${String(safeYear).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
      const monthEntries = yearEntries.filter((row) =>
        row.entryDate.startsWith(`${monthKey}-`),
      );
      const feelingCounts = new Map<JournalFeeling, number>();
      const tagCounts = new Map<string, number>();
      const energies: number[] = [];
      let words = 0;
      const activeDays = new Set<string>();
      for (const row of monthEntries) {
        activeDays.add(row.entryDate);
        words += computeVisibleRowWordCount(row, nowMs);
        for (const feeling of resolveRowFeelings(row)) {
          feelingCounts.set(feeling, (feelingCounts.get(feeling) ?? 0) + 1);
        }
        for (const tag of (row.tags ?? []) as string[]) {
          const normalized = tag.trim().toLowerCase();
          if (normalized) tagCounts.set(normalized, (tagCounts.get(normalized) ?? 0) + 1);
        }
        if (typeof row.energy === "number" && Number.isFinite(row.energy)) {
          energies.push(row.energy);
        }
      }
      const dominant = dominantFeelingFromCounts(feelingCounts);
      months.push({
        month: monthKey,
        entries: monthEntries.length,
        words,
        activeDays: activeDays.size,
        topFeeling: dominant,
        averageEnergy: averageOrNull(energies),
        count: monthEntries.length,
        dominantFeeling: dominant,
        topTags: topTagsFromCounts(tagCounts, 5),
      });
    }

    const weeklyGroups = new Map<
      string,
      {
        entries: typeof yearEntries;
        feelingCounts: Map<JournalFeeling, number>;
        feelings: Set<JournalFeeling>;
        energies: number[];
        anxiousEntries: number;
      }
    >();
    for (const row of yearEntries) {
      const weekStart = weekStartFor(row.entryDate);
      let group = weeklyGroups.get(weekStart);
      if (!group) {
        group = {
          entries: [],
          feelingCounts: new Map(),
          feelings: new Set(),
          energies: [],
          anxiousEntries: 0,
        };
        weeklyGroups.set(weekStart, group);
      }
      group.entries.push(row);
      const feelings = resolveRowFeelings(row);
      for (const feeling of feelings) {
        group.feelings.add(feeling);
        group.feelingCounts.set(feeling, (group.feelingCounts.get(feeling) ?? 0) + 1);
      }
      if (feelings.includes("anxious")) group.anxiousEntries += 1;
      if (typeof row.energy === "number" && Number.isFinite(row.energy)) {
        group.energies.push(row.energy);
      }
    }
    const weeklyMood: JournalWeeklyMoodBar[] = [...weeklyGroups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([weekStart, group]) => {
        const averageEnergy = averageOrNull(group.energies);
        return {
          weekStart,
          entryCount: group.entries.length,
          averageEnergy,
          dominantFeeling: dominantFeelingFromCounts(group.feelingCounts),
          feelings: JOURNAL_FEELINGS.filter((feeling) => group.feelings.has(feeling)),
          avgEnergy: averageEnergy,
          isMostlyAnxious: group.anxiousEntries * 2 > group.entries.length,
        };
      });

    const availableYears = [
      ...new Set(
        entryRows
          .map((row) => Number(row.entryDate.slice(0, 4)))
          .filter((value) => Number.isFinite(value)),
      ),
    ].sort((a, b) => b - a);

    const todaySuffix = todayLocal.slice(5);
    const todayYearPrefix = todayLocal.slice(0, 4);
    const onThisDayCandidates = entryRows
      .filter(
        (row) =>
          row.entryDate.slice(5) === todaySuffix &&
          row.entryDate.slice(0, 4) < todayYearPrefix,
      )
      .sort(
        (a, b) =>
          b.entryDate.localeCompare(a.entryDate) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      );
    let onThisDay: JournalOnThisDayPreview | null = null;
    const onRow = onThisDayCandidates[0];
    if (onRow) {
      const isLocked = isRowLocked(onRow, nowMs);
      const bodyPlain = computeRowBodyPlain(onRow);
      onThisDay = {
        id: onRow.id,
        entryDate: onRow.entryDate,
        title: deriveJournalTitle(onRow.title, isLocked ? "" : bodyPlain, onRow.entryDate),
        preview: isLocked ? "" : deriveJournalPreview(bodyPlain),
        wordCount: isLocked ? 0 : computeRowWordCount(onRow, bodyPlain),
        feelings: resolveRowFeelings(onRow),
        energy: onRow.energy ?? null,
        tags: (onRow.tags ?? []) as string[],
        isLocked,
        unlockAt: onRow.unlockAt ? onRow.unlockAt.toISOString() : null,
      };
    }

    const currentMonthKey = todayLocal.slice(0, 7);
    const recentFrozen = [...frozenDates]
      .filter((date) => date.startsWith(`${currentMonthKey}-`))
      .sort()
      .pop();
    const recentFreezeNotice = recentFrozen
      ? `Streak freeze used on ${recentFrozen}.`
      : null;

    return {
      year: safeYear,
      totalEntries: yearEntries.length,
      totalWords,
      activeDays: activeDateSet.size,
      currentStreak: streaks.currentStreak,
      longestStreak: streaks.longestStreak,
      topFeelings,
      averageEnergy: averageOrNull(yearEnergies),
      freezesUsedThisMonth: streaks.freezesUsedThisMonth,
      freezesRemaining: streaks.freezesRemaining,
      recentFreezeNotice,
      days,
      months,
      availableYears,
      weeklyMood,
      onThisDay,
    };
  }

  async listArchive(
    userId: string,
    filters: JournalArchiveFilters = {},
    now: Date = new Date(),
  ): Promise<JournalArchiveResult> {
    await ensureJournalFeelingSchema();
    const nowMs = now.getTime();

    // Archive previews only ever need the plain body, never raw markdown body.
    const rows = await db
      .select({
        id: journalEntries.id,
        entryDate: journalEntries.entryDate,
        title: journalEntries.title,
        bodyPlain: journalEntries.bodyPlain,
        wordCount: journalEntries.wordCount,
        feeling: journalEntries.feeling,
        feelings: journalEntries.feelings,
        feelingIntensity: journalEntries.feelingIntensity,
        energy: journalEntries.energy,
        influences: journalEntries.influences,
        tags: journalEntries.tags,
        isStarred: journalEntries.isStarred,
        isOneLine: journalEntries.isOneLine,
        isDraft: journalEntries.isDraft,
        unlockAt: journalEntries.unlockAt,
        deletedAt: journalEntries.deletedAt,
        source: journalEntries.source,
        sourceWeekStart: journalEntries.sourceWeekStart,
        createdAt: journalEntries.createdAt,
        updatedAt: journalEntries.updatedAt,
      })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          filters.trash
            ? isNotNull(journalEntries.deletedAt)
            : isNull(journalEntries.deletedAt),
        ),
      );
    const archiveRows: ArchiveRow[] = rows;

    const matching = archiveRows.filter((row) =>
      rowMatchesArchiveFilters(row, filters, undefined, nowMs),
    );
    const publishedMatching = matching.filter((row) => !row.isDraft);
    const draftCount = matching.length - publishedMatching.length;
    const query = filters.q?.trim() ?? "";
    const sorted = [...matching].sort((a, b) => {
      if (query) {
        const scoreDiff =
          archiveSearchScore(b, query, nowMs) - archiveSearchScore(a, query, nowMs);
        if (scoreDiff !== 0) return scoreDiff;
      }
      return (
        b.entryDate.localeCompare(a.entryDate) ||
        b.createdAt.getTime() - a.createdAt.getTime() ||
        b.id.localeCompare(a.id)
      );
    });

    const rawLimit = filters.limit;
    const limit =
      typeof rawLimit === "number" && Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.floor(rawLimit), 1), MAX_ARCHIVE_LIMIT)
        : MAX_ARCHIVE_LIMIT;
    const offset = decodeCursor(filters.cursor);
    const items = sorted
      .slice(offset, offset + limit)
      .map((row) => toPreview(row, filters.q, nowMs));
    const nextCursor =
      offset + limit < sorted.length ? encodeCursor(offset + limit) : null;

    // Facets describe published entries only; drafts are reported separately
    // via `draftCount` so draft metadata never inflates filter counts.
    const facetRows = (skip: "feelings" | "tags" | "influences") =>
      archiveRows.filter(
        (row) => !row.isDraft && rowMatchesArchiveFilters(row, filters, skip, nowMs),
      );

    const tagCounts = new Map<string, number>();
    for (const row of facetRows("tags")) {
      const seen = new Set<string>();
      for (const rawTag of (row.tags ?? []) as string[]) {
        const tag = rawTag.trim().toLowerCase();
        if (!tag || seen.has(tag)) continue;
        seen.add(tag);
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const feelingCounts = new Map<JournalFeeling, number>();
    for (const row of facetRows("feelings")) {
      for (const feeling of resolveRowFeelings(row)) {
        feelingCounts.set(feeling, (feelingCounts.get(feeling) ?? 0) + 1);
      }
    }
    const influenceCounts = new Map<JournalInfluence, number>();
    const validInfluences = new Set<string>(JOURNAL_INFLUENCES);
    for (const row of facetRows("influences")) {
      const seen = new Set<string>();
      for (const rawInfluence of (row.influences ?? []) as string[]) {
        if (!validInfluences.has(rawInfluence) || seen.has(rawInfluence)) continue;
        seen.add(rawInfluence);
        const influence = rawInfluence as JournalInfluence;
        influenceCounts.set(influence, (influenceCounts.get(influence) ?? 0) + 1);
      }
    }
    const facetYears = [
      ...new Set(
        publishedMatching
          .map((row) => Number(row.entryDate.slice(0, 4)))
          .filter((value) => Number.isFinite(value)),
      ),
    ].sort((a, b) => b - a);

    const facets: JournalFacets = {
      tags: [...tagCounts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
      feelings: [...feelingCounts.entries()]
        .map(([feeling, count]) => ({ feeling, count }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            JOURNAL_FEELINGS.indexOf(a.feeling) - JOURNAL_FEELINGS.indexOf(b.feeling),
        ),
      influences: [...influenceCounts.entries()]
        .map(([influence, count]) => ({ influence, count }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            JOURNAL_INFLUENCES.indexOf(a.influence) -
              JOURNAL_INFLUENCES.indexOf(b.influence),
        ),
      years: facetYears,
    };

    return {
      items,
      nextCursor,
      totalMatching: publishedMatching.length,
      draftCount,
      facets,
    };
  }

  async getTodaySnapshot(
    userId: string,
    dateOrNow?: string | Date,
    nowOverride: Date = new Date(),
  ): Promise<JournalTodaySnapshot> {
    const now = dateOrNow instanceof Date ? dateOrNow : nowOverride;
    const nowMs = now.getTime();
    const settingsRow = await getJournalSettingsRow(userId).catch(() => null);
    const timezone = await resolveUserTimezone(userId, settingsRow);
    const date =
      typeof dateOrNow === "string" && parseDateKeyParts(dateOrNow)
        ? dateOrNow
        : localDateForInstant(now, timezone);

    const todayEntries = await db
      .select({
        id: journalEntries.id,
        entryDate: journalEntries.entryDate,
        feeling: journalEntries.feeling,
        feelings: journalEntries.feelings,
        wordCount: journalEntries.wordCount,
        energy: journalEntries.energy,
        unlockAt: journalEntries.unlockAt,
        linkedGoalId: journalEntries.linkedGoalId,
      })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          eq(journalEntries.entryDate, date),
          isNull(journalEntries.deletedAt),
          eq(journalEntries.isDraft, false),
        ),
      );

    const combinedFeelings = new Set<JournalFeeling>();
    const todayEnergies: number[] = [];
    let wordCount = 0;
    let anyLocked = false;
    const linkedGoalIds = new Set<string>();
    for (const row of todayEntries) {
      for (const feeling of resolveRowFeelings(row)) combinedFeelings.add(feeling);
      if (typeof row.energy === "number" && Number.isFinite(row.energy)) {
        todayEnergies.push(row.energy);
      }
      wordCount += isRowLocked(row, nowMs)
        ? 0
        : typeof row.wordCount === "number"
          ? row.wordCount
          : 0;
      if (isRowLocked(row, nowMs)) anyLocked = true;
      if (row.linkedGoalId) linkedGoalIds.add(row.linkedGoalId);
    }

    const [entryDateRows, preferenceRows, freezeRows, settingsForStreak] = await Promise.all([
      db
        .select({ entryDate: journalEntries.entryDate })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.userId, userId),
            isNull(journalEntries.deletedAt),
            eq(journalEntries.isDraft, false),
          ),
        ),
      db
        .select({ journalHabitId: userPreferences.journalHabitId })
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .limit(1),
      db
        .select({ frozenDate: journalStreakFreezes.frozenDate })
        .from(journalStreakFreezes)
        .where(eq(journalStreakFreezes.userId, userId)),
      Promise.resolve(settingsRow),
    ]);

    const journalHabitId = preferenceRows[0]?.journalHabitId ?? null;
    let habitDates: string[] = [];
    if (journalHabitId) {
      const logRows = await db
        .select({ date: habitLogs.date })
        .from(habitLogs)
        .where(
          and(
            eq(habitLogs.userId, userId),
            eq(habitLogs.habitId, journalHabitId),
            eq(habitLogs.status, 1),
          ),
        );
      habitDates = logRows.map((row) => row.date);
    }
    const freezesPerMonth =
      settingsForStreak?.freezesPerMonth != null
        ? settingsForStreak.freezesPerMonth
        : SETTINGS_DEFAULT_FREEZES_PER_MONTH;
    const streaks = computeJournalStreaks({
      entryDates: entryDateRows.map((row) => row.entryDate),
      habitDates,
      frozenDates: freezeRows.map((row) => row.frozenDate),
      todayLocal: date,
      freezesPerMonth,
    });

    // Prompt: pinned prompts take priority; otherwise deterministic date hash.
    let promptCandidates: JournalPrompt[] = [];
    try {
      const promptRows = await db
        .select({
          id: journalPrompts.id,
          category: journalPrompts.category,
          text: journalPrompts.text,
        })
        .from(journalPrompts);
      promptCandidates = normalizePromptRows(promptRows);
    } catch {
      promptCandidates = [];
    }
    if (promptCandidates.length === 0) {
      promptCandidates = [...JOURNAL_DEFAULT_PROMPTS];
    }
    const pinnedRows = await db
      .select({ promptId: journalPinnedPrompts.promptId })
      .from(journalPinnedPrompts)
      .where(eq(journalPinnedPrompts.userId, userId))
      .orderBy(asc(journalPinnedPrompts.createdAt), asc(journalPinnedPrompts.id));
    const promptById = new Map(promptCandidates.map((prompt) => [prompt.id, prompt]));
    const pinnedPrompts = pinnedRows
      .map((row) => promptById.get(row.promptId))
      .filter((prompt): prompt is JournalPrompt => prompt !== undefined);
    const promptPool = pinnedPrompts.length > 0 ? pinnedPrompts : promptCandidates;
    const prompt =
      promptPool.length > 0
        ? promptPool[hashString(`${userId}:${date}`) % promptPool.length] ?? null
        : null;

    const activeHabits = await db
      .select({ id: habits.id, name: habits.name, position: habits.position })
      .from(habits)
      .where(and(eq(habits.userId, userId), eq(habits.isActive, true)))
      .orderBy(asc(habits.position), asc(habits.name));
    const dayLogs = await db
      .select({
        habitId: habitLogs.habitId,
        status: habitLogs.status,
        occurrence: habitLogs.occurrence,
      })
      .from(habitLogs)
      .where(and(eq(habitLogs.userId, userId), eq(habitLogs.date, date)));
    const logsByHabit = new Map<string, { status: number; occurrence: number }>();
    for (const log of dayLogs) {
      const existing = logsByHabit.get(log.habitId);
      if (!existing || log.status > existing.status) {
        logsByHabit.set(log.habitId, {
          status: log.status,
          occurrence: log.occurrence ?? 1,
        });
      }
    }
    const habitItems = activeHabits.map((habit) => {
      const log = logsByHabit.get(habit.id);
      return {
        habitId: habit.id,
        name: habit.name,
        status: log?.status ?? 0,
        occurrence: log?.occurrence ?? 1,
      };
    });

    const bounds = dateTimeBoundsForLocalDate(date);
    const focusRows = await db
      .select({
        id: focusSessions.id,
        kind: focusSessions.kind,
        label: focusSessions.label,
        durationSeconds: focusSessions.durationSeconds,
        status: focusSessions.status,
        startedAt: focusSessions.startedAt,
      })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, bounds.from),
          lte(focusSessions.startedAt, bounds.to),
        ),
      );
    const focusItems = focusRows
      .filter(
        (row) =>
          row.kind === "focus" &&
          localDateForInstant(row.startedAt, timezone) === date,
      )
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
      .map((row) => ({
        id: row.id,
        label: row.label ?? null,
        durationSeconds: row.durationSeconds ?? 0,
        status: row.status,
        startedAt: row.startedAt.toISOString(),
      }));
    const totalFocusSeconds = focusItems.reduce(
      (total, session) => total + session.durationSeconds,
      0,
    );
    const totalFocusMinutes = Math.round(totalFocusSeconds / 60);

    const completedTaskRows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        completedAt: tasks.completedAt,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.status, "completed"),
          isNotNull(tasks.completedAt),
          gte(tasks.completedAt, bounds.from),
          lte(tasks.completedAt, bounds.to),
        ),
      );
    const taskItems = completedTaskRows
      .filter(
        (row) =>
          row.completedAt != null &&
          localDateForInstant(row.completedAt, timezone) === date,
      )
      .sort(
        (a, b) =>
          (a.completedAt?.getTime() ?? 0) - (b.completedAt?.getTime() ?? 0),
      )
      .map((row) => ({
        id: row.id,
        title: row.title,
        completedAt: (row.completedAt as Date).toISOString(),
      }));

    const progressRows = await db
      .select({
        goalId: goalProgressEntries.goalId,
        value: goalProgressEntries.value,
        note: goalProgressEntries.note,
        recordedOn: goalProgressEntries.recordedOn,
      })
      .from(goalProgressEntries)
      .where(
        and(
          eq(goalProgressEntries.userId, userId),
          eq(goalProgressEntries.recordedOn, date),
        ),
      );
    const allGoalIds = [
      ...new Set([
        ...progressRows.map((row) => row.goalId),
        ...linkedGoalIds.values(),
      ]),
    ];
    const goalTitleMap = new Map<string, string>();
    if (allGoalIds.length > 0) {
      const goalRows = await db
        .select({ id: goals.id, title: goals.title })
        .from(goals)
        .where(and(eq(goals.userId, userId), inArray(goals.id, allGoalIds)));
      for (const goal of goalRows) goalTitleMap.set(goal.id, goal.title);
    }
    const goalItems: JournalTodayGoalItem[] = progressRows.map((row) => ({
      goalId: row.goalId,
      title: goalTitleMap.get(row.goalId) ?? "Goal",
      value: row.value,
      note: row.note ?? null,
      recordedOn: row.recordedOn,
      source: "progress",
    }));
    const linkedGoalItems: JournalTodayGoalItem[] = [...linkedGoalIds].map(
      (goalId) => ({
        goalId,
        title: goalTitleMap.get(goalId) ?? "Goal",
        source: "link",
      }),
    );

    return {
      date,
      hasEntry: todayEntries.length > 0,
      entryCount: todayEntries.length,
      wordCount,
      feelings: JOURNAL_FEELINGS.filter((feeling) => combinedFeelings.has(feeling)),
      energy: averageOrNull(todayEnergies),
      prompt,
      currentStreak: streaks.currentStreak,
      isLocked: anyLocked,
      habits: {
        total: activeHabits.length,
        completed: habitItems.filter((item) => item.status === 1).length,
        items: habitItems,
      },
      focus: {
        sessionCount: focusItems.length,
        totalMinutes: totalFocusMinutes,
        totalSeconds: totalFocusSeconds,
        sessions: focusItems,
      },
      tasksCompleted: {
        count: taskItems.length,
        items: taskItems,
      },
      goalsProgressed: {
        count: goalItems.length,
        items: goalItems,
        linkedGoals: linkedGoalItems,
      },
      focusMinutes: totalFocusMinutes,
      tasks: taskItems,
      goals: goalItems,
    };
  }

  async getInsights(userId: string, now: Date = new Date()): Promise<JournalInsight[]> {
    await ensureJournalFeelingSchema();
    const nowMs = now.getTime();
    const cached = insightsCache.get(userId);
    let rawInsights: JournalInsight[];
    if (cached && cached.expiresAt > nowMs) {
      rawInsights = cached.insights;
    } else {
      const entryRows = await db
        .select({
          entryDate: journalEntries.entryDate,
          feeling: journalEntries.feeling,
          feelings: journalEntries.feelings,
        })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.userId, userId),
            isNull(journalEntries.deletedAt),
            eq(journalEntries.isDraft, false),
          ),
        );
      const feelingsByDate = new Map<string, Set<JournalFeeling>>();
      for (const row of entryRows) {
        const existing = feelingsByDate.get(row.entryDate) ?? new Set<JournalFeeling>();
        for (const feeling of resolveRowFeelings(row)) existing.add(feeling);
        feelingsByDate.set(row.entryDate, existing);
      }
      const moodDays = [...feelingsByDate.entries()].map(([date, set]) => ({
        date,
        positive: isPositiveMood([...set]),
      }));
      const anxiousDays = [...feelingsByDate.entries()].map(([date, set]) => ({
        date,
        feelings: [...set],
      }));

      const habitRows = await db
        .select({ id: habits.id, name: habits.name })
        .from(habits)
        .where(eq(habits.userId, userId));
      const habitNameMap = new Map(habitRows.map((habit) => [habit.id, habit.name]));
      const logRows = await db
        .select({
          habitId: habitLogs.habitId,
          date: habitLogs.date,
          status: habitLogs.status,
        })
        .from(habitLogs)
        .where(eq(habitLogs.userId, userId));
      const habitDays = logRows.map((log) => ({
        habitId: log.habitId,
        habitName: habitNameMap.get(log.habitId) ?? null,
        date: log.date,
        completed: log.status === 1,
      }));

      rawInsights = [
        ...computeHabitMoodCorrelation({
          moodDays,
          habitDays,
          habits: habitRows,
        }),
        ...computeAnxiousTimeOfMonth({ days: anxiousDays }),
      ];
      insightsCache.set(userId, {
        expiresAt: nowMs + INSIGHTS_CACHE_TTL_MS,
        insights: rawInsights,
      });
    }

    const settingsRow = await getJournalSettingsRow(userId);
    const dismissed = settingsRow?.dismissedInsights ?? {};
    return rawInsights.filter((insight) => {
      const dismissedAt = dismissed[insight.id];
      if (typeof dismissedAt !== "number" || !Number.isFinite(dismissedAt)) return true;
      return nowMs - dismissedAt >= DISMISSED_INSIGHT_WINDOW_MS;
    });
  }

  async dismissInsight(
    userId: string,
    insightId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const nowMs = now.getTime();
    await ensureJournalSettingsRow(userId, now);
    const row = await getJournalSettingsRow(userId);
    const current = row?.dismissedInsights ?? {};
    const cutoff = nowMs - DISMISSED_INSIGHT_WINDOW_MS;
    const next: Record<string, number> = {};
    for (const [id, timestamp] of Object.entries(current)) {
      if (typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > cutoff) {
        next[id] = timestamp;
      }
    }
    next[insightId] = nowMs;
    await db
      .update(journalSettings)
      .set({ dismissedInsights: next, updatedAt: now })
      .where(eq(journalSettings.userId, userId));
    invalidateJournalInsightsCache(userId);
  }

  async getSettings(userId: string): Promise<JournalSettings> {
    return toSettings(await ensureJournalSettingsRow(userId));
  }

  async updateSettings(
    userId: string,
    patch: JournalSettingsPatch,
  ): Promise<JournalSettings> {
    const now = new Date();
    const values: Record<string, unknown> = { updatedAt: now };
    if (patch.lockTimeoutMinutes !== undefined) {
      if (
        typeof patch.lockTimeoutMinutes !== "number" ||
        !Number.isFinite(patch.lockTimeoutMinutes)
      ) {
        throw new ValidationError("Lock timeout must be a number.");
      }
      values.lockTimeoutMinutes = clampLockTimeoutMinutes(patch.lockTimeoutMinutes);
    }
    if (patch.blurPreviews !== undefined) {
      if (typeof patch.blurPreviews !== "boolean") {
        throw new ValidationError("Blur previews must be true or false.");
      }
      values.blurPreviews = patch.blurPreviews;
    }
    if (patch.reminderTime !== undefined) {
      if (patch.reminderTime === null) {
        values.reminderTime = null;
      } else if (
        typeof patch.reminderTime !== "string" ||
        !REMINDER_TIME_RE.test(patch.reminderTime)
      ) {
        throw new ValidationError("Reminder time must be HH:mm.");
      } else {
        values.reminderTime = patch.reminderTime;
      }
    }
    if (patch.reminderEnabled !== undefined) {
      if (typeof patch.reminderEnabled !== "boolean") {
        throw new ValidationError("Reminder enabled must be true or false.");
      }
      values.reminderEnabled = patch.reminderEnabled;
    }
    if (patch.timezone !== undefined) {
      if (patch.timezone === null) {
        values.timezone = null;
      } else if (typeof patch.timezone !== "string") {
        throw new ValidationError("Timezone must be a valid IANA identifier.");
      } else {
        const timezone = safeTimezone(patch.timezone);
        if (!timezone) {
          throw new ValidationError("Timezone must be a valid IANA identifier.");
        }
        values.timezone = timezone;
      }
    }
    if (patch.freezesPerMonth !== undefined) {
      if (
        typeof patch.freezesPerMonth !== "number" ||
        !Number.isFinite(patch.freezesPerMonth)
      ) {
        throw new ValidationError("Freezes per month must be a number.");
      }
      values.freezesPerMonth = Math.min(
        10,
        Math.max(0, Math.round(patch.freezesPerMonth)),
      );
    }
    if (patch.shareStreakOnly !== undefined) {
      if (typeof patch.shareStreakOnly !== "boolean") {
        throw new ValidationError("Share streak only must be true or false.");
      }
      values.shareStreakOnly = patch.shareStreakOnly;
    }

    await ensureJournalSettingsRow(userId, now);
    await db
      .update(journalSettings)
      .set(values)
      .where(eq(journalSettings.userId, userId));
    return this.getSettings(userId);
  }

  async listPrompts(userId: string): Promise<JournalPromptList> {
    let base: JournalPrompt[] = [];
    try {
      const promptRows = await db
        .select({
          id: journalPrompts.id,
          category: journalPrompts.category,
          text: journalPrompts.text,
        })
        .from(journalPrompts);
      base = normalizePromptRows(promptRows);
    } catch {
      base = [];
    }
    if (base.length === 0) base = [...JOURNAL_DEFAULT_PROMPTS];

    const pinnedRows = await db
      .select({ promptId: journalPinnedPrompts.promptId })
      .from(journalPinnedPrompts)
      .where(eq(journalPinnedPrompts.userId, userId))
      .orderBy(asc(journalPinnedPrompts.createdAt), asc(journalPinnedPrompts.id));
    const pinnedPromptIds = pinnedRows.map((row) => row.promptId);
    const pinnedSet = new Set(pinnedPromptIds);
    const prompts = [...base]
      .sort(comparePrompts)
      .map((prompt) => ({ ...prompt, pinned: pinnedSet.has(prompt.id) }));
    return { prompts, pinnedPromptIds };
  }

  async togglePinPrompt(userId: string, promptId: string): Promise<JournalPromptList> {
    const current = await this.listPrompts(userId);
    if (!current.prompts.some((prompt) => prompt.id === promptId)) {
      throw new NotFoundError("Journal prompt not found.");
    }
    const isPinned = current.pinnedPromptIds.includes(promptId);
    if (isPinned) {
      await db
        .delete(journalPinnedPrompts)
        .where(
          and(
            eq(journalPinnedPrompts.userId, userId),
            eq(journalPinnedPrompts.promptId, promptId),
          ),
        );
    } else {
      await db
        .insert(journalPinnedPrompts)
        .values({
          id: ulid(),
          userId,
          promptId,
          createdAt: new Date(),
        })
        .onConflictDoNothing();
    }
    return this.listPrompts(userId);
  }

  async exportEntries(
    userId: string,
    now: Date = new Date(),
  ): Promise<JournalExportResult> {
    await ensureJournalFeelingSchema();
    const nowMs = now.getTime();
    const [settingsRow, rows] = await Promise.all([
      getJournalSettingsRow(userId),
      db
        .select({
          id: journalEntries.id,
          entryDate: journalEntries.entryDate,
          title: journalEntries.title,
          body: journalEntries.body,
          feeling: journalEntries.feeling,
          feelings: journalEntries.feelings,
          energy: journalEntries.energy,
          tags: journalEntries.tags,
          isDraft: journalEntries.isDraft,
          unlockAt: journalEntries.unlockAt,
          createdAt: journalEntries.createdAt,
        })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.userId, userId),
            isNull(journalEntries.deletedAt),
          ),
        )
        .orderBy(asc(journalEntries.entryDate), asc(journalEntries.createdAt)),
    ]);

    let excludedLockedCount = 0;
    const excludedSealedLetters: JournalExcludedSealedLetter[] = [];
    const included = rows.filter((row) => {
      if (isRowLocked(row, nowMs)) {
        excludedLockedCount += 1;
        excludedSealedLetters.push({
          id: row.id,
          title: row.title ?? null,
          entryDate: row.entryDate,
          unlockAt: row.unlockAt ? row.unlockAt.toISOString() : null,
        });
        return false;
      }
      return true;
    });

    const lines: string[] = ["# Journal", ""];
    if (included.length === 0) {
      lines.push("_No entries to export._");
    }
    for (const row of included) {
      const title = row.title?.trim();
      lines.push(`## ${row.entryDate}${title ? ` — ${title}` : ""}`);
      lines.push(`Status: ${row.isDraft ? "Draft" : "Published"}`);
      const feelings = resolveRowFeelings(row);
      if (feelings.length > 0) lines.push(`**Feelings:** ${feelings.join(", ")}`);
      if (typeof row.energy === "number" && Number.isFinite(row.energy)) {
        lines.push(`**Energy:** ${row.energy}/5`);
      }
      const tags = ((row.tags ?? []) as string[]).filter(Boolean);
      if (tags.length > 0) lines.push(`**Tags:** ${tags.map((tag) => `#${tag}`).join(" ")}`);
      lines.push("", row.body ?? "", "");
    }

    const timezone = await resolveUserTimezone(userId, settingsRow);
    const dateKey = localDateForInstant(now, timezone);
    return {
      content: `${lines.join("\n").trimEnd()}\n`,
      filename: `ethos-journal-${dateKey}.md`,
      mimeType: "text/markdown; charset=utf-8",
      excludedLockedCount,
      excludedSealedLetters,
      entryCount: included.length,
    };
  }
}

export const journalRepository = new JournalRepository();
