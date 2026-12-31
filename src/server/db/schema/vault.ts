import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { VAULT_AVAILABILITIES, VAULT_CATEGORIES } from "@/domain/vault";

/**
 * ETHOS RESOLVE Phase 3 — the global ETHOS Vault reward catalogue.
 *
 * Read-only discovery data: no user reference, no entitlement and no ledger
 * link. `resolve_price` and `feature_key` are nullable and stay null for the
 * initial `coming_soon` entries.
 */
export const rewardsCatalogue = sqliteTable(
  "rewards_catalogue",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    slug: text("slug").notNull(),
    category: text("category", { enum: VAULT_CATEGORIES }).notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    details: text("details").notNull(),
    /** Stable icon key (not an image URL); the client maps it to a glyph. */
    icon: text("icon").notNull(),
    availability: text("availability", { enum: VAULT_AVAILABILITIES })
      .notNull()
      .default("coming_soon"),
    sortOrder: integer("sort_order").notNull().default(0),
    resolvePrice: integer("resolve_price"),
    featureKey: text("feature_key"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("rewards_catalogue_slug_uidx").on(table.slug),
    check(
      "rewards_catalogue_category_check",
      sql`${table.category} in ('insights', 'ai', 'themes', 'challenges')`
    ),
    check(
      "rewards_catalogue_availability_check",
      sql`${table.availability} in ('draft', 'coming_soon', 'early_access', 'available', 'sold_out', 'retired')`
    ),
  ]
);

export type RewardCatalogueRow = typeof rewardsCatalogue.$inferSelect;
