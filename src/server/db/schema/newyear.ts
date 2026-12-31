import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { users } from "./auth";

/**
 * Per-user state for the ETHOS 2027 New Year campaign. Rows are created lazily
 * on the first eligible read or write; the unique user key keeps every write
 * idempotent and retry-safe.
 */
export const newYearCampaignStates = sqliteTable(
  "new_year_campaign_states",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull().default("new-year-2027"),
    acknowledged: integer("acknowledged", { mode: "boolean" }).notNull().default(false),
    deferred: integer("deferred", { mode: "boolean" }).notNull().default(false),
    deferredAt: integer("deferred_at", { mode: "timestamp_ms" }),
    firstImpressionAt: integer("first_impression_at", { mode: "timestamp_ms" }).notNull(),
    lastShownAt: integer("last_shown_at", { mode: "timestamp_ms" }),
    pushDelivered: integer("push_delivered", { mode: "boolean" }).notNull().default(false),
    pushDeliveredAt: integer("push_delivered_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("new_year_campaign_states_user_uidx").on(table.userId),
    index("new_year_campaign_states_campaign_idx").on(table.campaignId),
  ]
);

export type NewYearCampaignStateRow = typeof newYearCampaignStates.$inferSelect;

/**
 * Push-only delivery state for the New Year campaign, separated from the in-app
 * `new_year_campaign_states` row so a push delivery never creates an in-app
 * impression. One row per user/campaign; `claim_token` + `claim_expires_at`
 * form a recoverable lease so a crashed dispatcher's claim can be reclaimed
 * after expiry. Legacy `push_delivered`/`push_delivered_at` columns on
 * `new_year_campaign_states` are retained but no longer written by push code.
 */
export const newYearPushDeliveries = sqliteTable(
  "new_year_push_deliveries",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull().default("new-year-2027"),
    delivered: integer("delivered", { mode: "boolean" }).notNull().default(false),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
    claimToken: text("claim_token"),
    claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
    claimExpiresAt: integer("claim_expires_at", { mode: "timestamp_ms" }),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastAttemptAt: integer("last_attempt_at", { mode: "timestamp_ms" }),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    lastFailure: text("last_failure"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("new_year_push_deliveries_user_campaign_uidx").on(
      table.userId,
      table.campaignId
    ),
    index("new_year_push_deliveries_campaign_idx").on(table.campaignId),
    index("new_year_push_deliveries_campaign_delivered_idx").on(
      table.campaignId,
      table.delivered
    ),
  ]
);

export type NewYearPushDeliveryRow = typeof newYearPushDeliveries.$inferSelect;
