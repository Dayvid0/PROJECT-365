import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { RESOLVE_AWARD_STATES, RESOLVE_TRANSACTION_KINDS } from "@/lib/constants";
import { users } from "./auth";

/**
 * ETHOS RESOLVE Phase 1 — the append-only rewards ledger and its guards.
 *
 * The wallet is a cached projection: every field is reconstructable from
 * `resolve_transactions` (see recomputeWalletTotals / recomputeWalletFromLedger).
 * `resolve_completion_awards` is the exactly-once guard per (user, habit, local
 * calendar date) and is never deleted on reversal — it flips state instead.
 * Schedule integrity reuses the existing effective-dated `habit_schedule_versions`.
 */
export const resolveRuleVersions = sqliteTable(
  "resolve_rule_versions",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    version: integer("version").notNull(),
    pointsPerQualifyingDay: integer("points_per_qualifying_day").notNull().default(10),
    /** Local YYYY-MM-DD launch date for this version; awards need habit_date >= this. */
    effectiveFromDate: text("effective_from_date").notNull(),
    effectiveUntilDate: text("effective_until_date"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    config: text("config", { mode: "json" }).$type<Record<string, unknown> | null>(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("resolve_rule_versions_version_uidx").on(table.version),
    index("resolve_rule_versions_effective_idx").on(table.isActive, table.effectiveFromDate),
  ]
);

export const resolveWallets = sqliteTable("resolve_wallets", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  availableBalance: integer("available_balance").notNull().default(0),
  /** Net of reversals: gross earns − reversals + adjustments. */
  lifetimeEarned: integer("lifetime_earned").notNull().default(0),
  /** Reserved for Phase 2 spending; always 0 in Phase 1. */
  lifetimeSpent: integer("lifetime_spent").notNull().default(0),
  /** Total reversal magnitude (positive). */
  lifetimeReversed: integer("lifetime_reversed").notNull().default(0),
  version: integer("version").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const resolveTransactions = sqliteTable(
  "resolve_transactions",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: RESOLVE_TRANSACTION_KINDS }).notNull(),
    /** Signed: earns are positive, reversals negative. */
    amountResolve: integer("amount_resolve").notNull(),
    habitId: text("habit_id"),
    habitDate: text("habit_date"),
    timezone: text("timezone"),
    source: text("source"),
    ruleVersion: integer("rule_version"),
    completionAwardId: text("completion_award_id"),
    referenceTxId: text("reference_tx_id").references((): AnySQLiteColumn => resolveTransactions.id, {
      onDelete: "set null",
    }),
    idempotencyKey: text("idempotency_key").notNull(),
    reason: text("reason"),
    metadata: text("metadata", { mode: "json" }).$type<Record<string, unknown> | null>(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("resolve_transactions_idempotency_key_uidx").on(table.idempotencyKey),
    index("resolve_transactions_user_created_idx").on(table.userId, table.createdAt),
    index("resolve_transactions_user_kind_idx").on(table.userId, table.kind),
    index("resolve_transactions_user_habit_date_idx").on(table.userId, table.habitId, table.habitDate),
    index("resolve_transactions_award_idx").on(table.completionAwardId),
    check("resolve_transactions_amount_check", sql`${table.amountResolve} <> 0`),
  ]
);

export const resolveCompletionAwards = sqliteTable(
  "resolve_completion_awards",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    habitId: text("habit_id").notNull(),
    habitNameSnapshot: text("habit_name_snapshot").notNull(),
    habitDate: text("habit_date").notNull(),
    timezone: text("timezone").notNull(),
    wasScheduled: integer("was_scheduled", { mode: "boolean" }).notNull(),
    scheduleSnapshot: text("schedule_snapshot", { mode: "json" }).$type<Record<string, unknown> | null>(),
    scheduleVersion: integer("schedule_version"),
    state: text("state", { enum: RESOLVE_AWARD_STATES }).notNull(),
    activeTxId: text("active_tx_id"),
    earnSequence: integer("earn_sequence").notNull().default(1),
    reversalSequence: integer("reversal_sequence").notNull().default(0),
    awardedAt: integer("awarded_at", { mode: "timestamp_ms" }),
    reversedAt: integer("reversed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("resolve_completion_awards_user_habit_date_uidx").on(
      table.userId,
      table.habitId,
      table.habitDate
    ),
    index("resolve_completion_awards_user_state_idx").on(table.userId, table.state),
    index("resolve_completion_awards_user_date_idx").on(table.userId, table.habitDate),
  ]
);

/**
 * ETHOS RESOLVE Phase 1.3 — restored habit-day provenance.
 *
 * Records every (user, remapped habit id, local date) that appeared in a
 * restored workspace backup's logs. These days are historical: RESOLVE may
 * never be created for them regardless of later log edits, source changes,
 * deletions or recreations. Existing earned RESOLVE is untouched. Keys are
 * derived from the backup logs themselves (not from backup metadata), so
 * legacy backups without provenance fields are covered identically.
 *
 * `habit_id` deliberately has no FK to `habits`: restore deletes and recreates
 * habits with new ids, and these rows must outlive the restored habit rows.
 */
export const restoreHistory = sqliteTable(
  "restore_history",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    habitId: text("habit_id").notNull(),
    date: text("date").notNull(),
  },
  (table) => [
    uniqueIndex("restore_history_user_habit_date_uidx").on(table.userId, table.habitId, table.date),
  ]
);

export type ResolveRuleVersionRow = typeof resolveRuleVersions.$inferSelect;
export type ResolveWalletRow = typeof resolveWallets.$inferSelect;
export type ResolveTransactionRow = typeof resolveTransactions.$inferSelect;
export type ResolveCompletionAwardRow = typeof resolveCompletionAwards.$inferSelect;
export type RestoreHistoryRow = typeof restoreHistory.$inferSelect;
