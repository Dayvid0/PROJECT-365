import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import { PERK_KINDS } from "@/domain/perks";
import { users } from "./auth";

/**
 * Owner-granted perks (migration 0043). A row is a recorded entitlement, not an
 * enforced gate: nothing in the product reads it yet. Revocation stamps the row
 * instead of deleting it so the grant history stays auditable.
 *
 * `resolve_tx_id` links a Resolve Currency grant to the real ledger adjustment
 * written in `resolve_transactions` in the same transaction.
 */
export const userPerks = sqliteTable(
  "user_perks",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    perkKey: text("perk_key").notNull(),
    perkKind: text("perk_kind", { enum: PERK_KINDS }).notNull(),
    reason: text("reason"),
    grantedBy: text("granted_by").notNull(),
    grantedAt: integer("granted_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    revokedBy: text("revoked_by"),
    revokeReason: text("revoke_reason"),
    resolveAmount: integer("resolve_amount"),
    resolveTxId: text("resolve_tx_id"),
  },
  (table) => [
    index("user_perks_user_idx").on(table.userId),
    index("user_perks_active_idx").on(table.userId, table.revokedAt, table.expiresAt),
  ]
);

/**
 * Owner-console access audit (migration 0043). The platform owner may see an
 * account's name, email and avatar, so every profile view and every perk write
 * is logged. `target_user_id` has no foreign key: the log must outlive the
 * account it describes.
 */
export const ownerAuditLog = sqliteTable(
  "owner_audit_log",
  {
    id: text("id").primaryKey().$defaultFn(() => ulid()),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    targetUserId: text("target_user_id"),
    metadata: text("metadata", { mode: "json" }).$type<Record<string, unknown> | null>(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    index("owner_audit_log_created_idx").on(table.createdAt),
    index("owner_audit_log_target_idx").on(table.targetUserId),
  ]
);

export type UserPerkRow = typeof userPerks.$inferSelect;
export type OwnerAuditLogRow = typeof ownerAuditLog.$inferSelect;
