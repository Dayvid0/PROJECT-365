import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { users } from "./auth";

/**
 * Curated quotes synced from the vendored QuoteSlate snapshot (and, later, any
 * other attributed source). Keeping the attribution beside every row means a
 * saved quote can always render its source even if the upstream dataset moves.
 */
export const quotes = sqliteTable(
  "quotes",
  {
    /** Original QuoteSlate id; stable across syncs. */
    id: integer("id").primaryKey(),
    text: text("text").notNull(),
    author: text("author").notNull(),
    /** JSON array of lowercase tags, used for theme rotation. */
    tags: text("tags").notNull().default("[]"),
    /** sha256 of the normalised text, for de-duplication across sources. */
    textHash: text("text_hash").notNull(),
    source: text("source").notNull().default("QuoteSlate"),
    sourceUrl: text("source_url").notNull(),
    license: text("license").notNull(),
    attribution: text("attribution").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("quotes_text_hash_uidx").on(table.textHash),
    index("quotes_active_id_idx").on(table.isActive, table.id),
    index("quotes_source_idx").on(table.source),
  ]
);

/**
 * One resolved quote per subject + surface + calendar day. Landing uses the
 * shared subject "landing"; Today uses the account id, so two people never
 * share (or leak) their daily copy. The unique index makes the cache safe
 * under concurrent requests.
 */
export const dailyQuotes = sqliteTable(
  "daily_quotes",
  {
    subject: text("subject").notNull(),
    surface: text("surface", { enum: ["landing", "today"] }).notNull(),
    date: text("date").notNull(), // YYYY-MM-DD
    quoteId: integer("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "restrict" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.subject, table.surface, table.date] }),
    index("daily_quotes_quote_idx").on(table.quoteId),
    index("daily_quotes_subject_date_idx").on(table.subject, table.surface, table.date),
  ]
);

/** Explicit, private favourites. Deleting the account removes them too. */
export const quoteFavorites = sqliteTable(
  "quote_favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    quoteId: integer("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.quoteId] }),
    index("quote_favorites_user_created_idx").on(table.userId, table.createdAt),
  ]
);

export type QuoteRow = typeof quotes.$inferSelect;
export type DailyQuoteRow = typeof dailyQuotes.$inferSelect;
export type QuoteFavoriteRow = typeof quoteFavorites.$inferSelect;
