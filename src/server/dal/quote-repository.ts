import { createHash } from "node:crypto";
import { and, count, desc, eq, gte, lte, ne, notInArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { dailyQuotes, quoteFavorites, quotes } from "@/server/db/schema";
import { getAllQuotes, getQuoteThemeForDate, QUOTE_DATASET } from "@/lib/quotes";
import { hashString } from "@/lib/quotes/seed";
import type { DailyQuote, QuoteRecord, QuoteSurface, SavedQuote } from "@/lib/quotes/types";
import { insertInBatches } from "./batch";
import { NotFoundError } from "./errors";

/**
 * How long a person should go without seeing the same quote again. With a
 * curated pool of 2,000+ quotes this is comfortably deep enough to feel fresh
 * without ever exhausting the source.
 */
export const QUOTE_REPEAT_WINDOW_DAYS = 60;

const QUOTE_SYNC_BATCH_SIZE = 75;
const THEME_POOL_MINIMUM = 20;
const LANDING_SUBJECT = "landing";

/**
 * Kept in step with migration 0016. Environments that predate the quote tables
 * (or a fresh local database) can self-heal on first use, so the daily card
 * never stays on the vendored fallback just because a deploy skipped a manual
 * migration. Every statement is additive and idempotent.
 */
const QUOTE_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS \`quotes\` (
    \`id\` integer PRIMARY KEY NOT NULL,
    \`text\` text NOT NULL,
    \`author\` text NOT NULL,
    \`tags\` text DEFAULT '[]' NOT NULL,
    \`text_hash\` text NOT NULL,
    \`source\` text DEFAULT 'QuoteSlate' NOT NULL,
    \`source_url\` text NOT NULL,
    \`license\` text NOT NULL,
    \`attribution\` text NOT NULL,
    \`is_active\` integer DEFAULT true NOT NULL,
    \`created_at\` integer NOT NULL,
    \`updated_at\` integer NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`quotes_text_hash_uidx\` ON \`quotes\` (\`text_hash\`)`,
  `CREATE INDEX IF NOT EXISTS \`quotes_active_id_idx\` ON \`quotes\` (\`is_active\`,\`id\`)`,
  `CREATE INDEX IF NOT EXISTS \`quotes_source_idx\` ON \`quotes\` (\`source\`)`,
  `CREATE TABLE IF NOT EXISTS \`daily_quotes\` (
    \`subject\` text NOT NULL,
    \`surface\` text NOT NULL,
    \`date\` text NOT NULL,
    \`quote_id\` integer NOT NULL,
    \`created_at\` integer NOT NULL,
    PRIMARY KEY(\`subject\`, \`surface\`, \`date\`),
    FOREIGN KEY (\`quote_id\`) REFERENCES \`quotes\`(\`id\`) ON UPDATE no action ON DELETE restrict
  )`,
  `CREATE INDEX IF NOT EXISTS \`daily_quotes_quote_idx\` ON \`daily_quotes\` (\`quote_id\`)`,
  `CREATE INDEX IF NOT EXISTS \`daily_quotes_subject_date_idx\` ON \`daily_quotes\` (\`subject\`,\`surface\`,\`date\`)`,
  `CREATE TABLE IF NOT EXISTS \`quote_favorites\` (
    \`user_id\` text NOT NULL,
    \`quote_id\` integer NOT NULL,
    \`created_at\` integer NOT NULL,
    PRIMARY KEY(\`user_id\`, \`quote_id\`),
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    FOREIGN KEY (\`quote_id\`) REFERENCES \`quotes\`(\`id\`) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE INDEX IF NOT EXISTS \`quote_favorites_user_created_idx\` ON \`quote_favorites\` (\`user_id\`,\`created_at\`)`,
];

let seedPromise: Promise<void> | null = null;
let schemaPromise: Promise<void> | null = null;

async function ensureQuoteSchema(): Promise<void> {
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    const result = await db.run(
      sql`SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('quotes', 'daily_quotes', 'quote_favorites')`
    );
    if (Number(result.rows[0]?.count ?? 0) === 3) return;

    for (const statement of QUOTE_SCHEMA_STATEMENTS) {
      await db.run(sql.raw(statement));
    }
  })();

  try {
    await schemaPromise;
  } catch (error) {
    schemaPromise = null;
    throw error;
  }
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

function textHash(value: string): string {
  return createHash("sha256").update(normalizeText(value).toLowerCase()).digest("hex");
}

function parseTags(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === "string")
      : [];
  } catch {
    return [];
  }
}

function shiftDate(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function toDailyQuote(
  row: {
    id: number;
    text: string;
    author: string;
    tags: string;
    source: string;
    sourceUrl: string;
    license: string;
    attribution: string;
  },
  date: string,
  surface: QuoteSurface
): DailyQuote {
  return {
    id: row.id,
    text: row.text,
    author: row.author,
    tags: parseTags(row.tags),
    date,
    surface,
    attribution: row.attribution,
    attributionUrl: row.sourceUrl,
    license: row.license,
    source: row.source,
  };
}

const quoteColumns = {
  id: quotes.id,
  text: quotes.text,
  author: quotes.author,
  tags: quotes.tags,
  source: quotes.source,
  sourceUrl: quotes.sourceUrl,
  license: quotes.license,
  attribution: quotes.attribution,
};

function syncRows(records: readonly QuoteRecord[]) {
  const now = new Date();
  return records.map((quote) => ({
    id: quote.id,
    text: normalizeText(quote.text),
    author: quote.author.trim(),
    tags: JSON.stringify(quote.tags.map((tag) => tag.toLowerCase())),
    textHash: textHash(quote.text),
    source: QUOTE_DATASET.source,
    sourceUrl: QUOTE_DATASET.sourceUrl,
    license: QUOTE_DATASET.license,
    attribution: QUOTE_DATASET.attribution || "Quotes powered by the QuoteSlate API",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }));
}

/**
 * Upsert the curated snapshot into Daymark's own database. Safe to call on a
 * schedule: ids are stable and every write is idempotent.
 */
export async function syncQuotes(
  records: readonly QuoteRecord[] = getAllQuotes()
): Promise<{ total: number; upserted: number }> {
  if (records.length === 0) return { total: 0, upserted: 0 };

  await ensureQuoteSchema();

  let upserted = 0;
  await insertInBatches(
    syncRows(records),
    async (batch) => {
      await db
        .insert(quotes)
        .values(batch)
        .onConflictDoUpdate({
          target: quotes.id,
          set: {
            text: sql`excluded.text`,
            author: sql`excluded.author`,
            tags: sql`excluded.tags`,
            textHash: sql`excluded.text_hash`,
            source: sql`excluded.source`,
            sourceUrl: sql`excluded.source_url`,
            license: sql`excluded.license`,
            attribution: sql`excluded.attribution`,
            isActive: sql`excluded.is_active`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
      upserted += batch.length;
    },
    QUOTE_SYNC_BATCH_SIZE
  );

  return { total: records.length, upserted };
}

/**
 * Seed on first use so a fresh database works before the cron has run. The
 * in-process promise collapses concurrent cold-start requests; cross-instance
 * races are harmless because the upsert is idempotent.
 */
export async function ensureQuotesSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    await ensureQuoteSchema();
    const [row] = await db.select({ value: count() }).from(quotes);
    if (Number(row?.value ?? 0) > 0) return;
    await syncQuotes();
  })();

  try {
    await seedPromise;
  } catch (error) {
    seedPromise = null;
    throw error;
  }
}

async function recentQuoteIds(
  subject: string,
  surface: QuoteSurface,
  date: string
): Promise<number[]> {
  const since = shiftDate(date, -QUOTE_REPEAT_WINDOW_DAYS);
  const until = shiftDate(date, QUOTE_REPEAT_WINDOW_DAYS);
  const rows = await db
    .select({ quoteId: dailyQuotes.quoteId })
    .from(dailyQuotes)
    .where(
      and(
        eq(dailyQuotes.subject, subject),
        eq(dailyQuotes.surface, surface),
        gte(dailyQuotes.date, since),
        lte(dailyQuotes.date, until),
        ne(dailyQuotes.date, date)
      )
    );
  return rows.map((row) => row.quoteId);
}

async function candidateQuoteIds(options: {
  subject: string;
  surface: QuoteSurface;
  date: string;
}): Promise<number[]> {
  const { subject, surface, date } = options;
  const recent = await recentQuoteIds(subject, surface, date);
  const base: SQL[] = [eq(quotes.isActive, true)];
  if (recent.length > 0) base.push(notInArray(quotes.id, recent));

  const read = async (extra?: SQL) => {
    const rows = await db
      .select({ id: quotes.id })
      .from(quotes)
      .where(extra ? and(...base, extra) : and(...base))
      .orderBy(quotes.id);
    return rows.map((row) => row.id);
  };

  if (surface === "today") {
    const theme = getQuoteThemeForDate(date);
    const themed = await read(sql`${quotes.tags} LIKE ${`%"${theme}"%`}`);
    if (themed.length >= THEME_POOL_MINIMUM) return themed;
  }

  const pool = await read();
  if (pool.length > 0) return pool;

  // Extremely unlikely with a large pool, but never leave the card empty if a
  // subject has somehow seen every quote inside the repeat window.
  const fallback = await db
    .select({ id: quotes.id })
    .from(quotes)
    .where(eq(quotes.isActive, true))
    .orderBy(quotes.id);
  return fallback.map((row) => row.id);
}

async function findCachedDailyQuote(
  subject: string,
  surface: QuoteSurface,
  date: string
): Promise<DailyQuote | null> {
  const [row] = await db
    .select(quoteColumns)
    .from(dailyQuotes)
    .innerJoin(quotes, eq(dailyQuotes.quoteId, quotes.id))
    .where(
      and(
        eq(dailyQuotes.subject, subject),
        eq(dailyQuotes.surface, surface),
        eq(dailyQuotes.date, date)
      )
    )
    .limit(1);

  return row ? toDailyQuote(row, date, surface) : null;
}

/**
 * Resolve (and cache) the quote for a subject + surface + day. Landing passes
 * the shared "landing" subject; Today passes the authenticated account id.
 */
export async function getDailyQuote(options: {
  subject: string;
  surface: QuoteSurface;
  date: string;
}): Promise<DailyQuote> {
  const { subject, surface, date } = options;

  await ensureQuotesSeeded();

  const cached = await findCachedDailyQuote(subject, surface, date);
  if (cached) return cached;

  const pool = await candidateQuoteIds({ subject, surface, date });
  if (pool.length === 0) {
    throw new Error("No active quotes are available.");
  }

  // Deterministic per subject/day so retries and concurrent requests converge,
  // while the recent-history exclusion makes consecutive days advance.
  const index = hashString(`${subject}:${surface}:${date}`) % pool.length;
  const quoteId = pool[index]!;

  await db
    .insert(dailyQuotes)
    .values({ subject, surface, date, quoteId })
    .onConflictDoNothing();

  const resolved = await findCachedDailyQuote(subject, surface, date);
  if (!resolved) throw new Error("Failed to cache the daily quote.");
  return resolved;
}

/** Shared landing subject so everyone sees the same cacheable quote of the day. */
export function landingSubject(): string {
  return LANDING_SUBJECT;
}

async function findQuote(quoteId: number) {
  const [row] = await db
    .select(quoteColumns)
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.isActive, true)))
    .limit(1);
  return row ?? null;
}

export async function listFavoriteQuotes(userId: string): Promise<SavedQuote[]> {
  const rows = await db
    .select({
      ...quoteColumns,
      savedAt: quoteFavorites.createdAt,
    })
    .from(quoteFavorites)
    .innerJoin(quotes, eq(quoteFavorites.quoteId, quotes.id))
    .where(eq(quoteFavorites.userId, userId))
    .orderBy(desc(quoteFavorites.createdAt));

  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    author: row.author,
    tags: parseTags(row.tags),
    attribution: row.attribution,
    attributionUrl: row.sourceUrl,
    license: row.license,
    source: row.source,
    savedAt: row.savedAt.toISOString(),
  }));
}

export async function addQuoteFavorite(userId: string, quoteId: number): Promise<void> {
  const quote = await findQuote(quoteId);
  if (!quote) throw new NotFoundError("Quote not found.");
  await db
    .insert(quoteFavorites)
    .values({ userId, quoteId })
    .onConflictDoNothing();
}

export async function removeQuoteFavorite(userId: string, quoteId: number): Promise<void> {
  await db
    .delete(quoteFavorites)
    .where(and(eq(quoteFavorites.userId, userId), eq(quoteFavorites.quoteId, quoteId)));
}
