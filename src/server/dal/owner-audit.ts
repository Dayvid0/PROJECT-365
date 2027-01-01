import { desc, inArray } from "drizzle-orm";
import { ulid } from "ulidx";
import type { OwnerAuditAction } from "@/domain/perks";
import { db, ownerAuditLog, users, type DbExecutor } from "@/server/db";

/** Append-only record of owner-console access to account data (migration 0043). */

export interface OwnerAuditInput {
  actorId: string;
  action: OwnerAuditAction;
  targetUserId?: string | null;
  metadata?: Record<string, unknown> | null;
  executor?: DbExecutor;
}

/** Insert one audit row. Pass `executor` to make it atomic with the write it records. */
export async function recordOwnerAudit(input: OwnerAuditInput): Promise<string> {
  const executor = input.executor ?? db;
  const id = ulid();
  await executor.insert(ownerAuditLog).values({
    id,
    actorId: input.actorId,
    action: input.action,
    targetUserId: input.targetUserId ?? null,
    metadata: input.metadata ?? null,
    createdAt: new Date(),
  });
  return id;
}

export interface OwnerAuditEntry {
  id: string;
  action: string;
  actorId: string;
  actorName: string | null;
  actorEmail: string | null;
  targetUserId: string | null;
  targetName: string | null;
  targetEmail: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export const OWNER_AUDIT_PAGE_SIZE = 50;
export const OWNER_AUDIT_MAX_LIMIT = 200;

/**
 * Newest-first audit entries with actor/target display names resolved in one
 * extra query. The log outlives accounts it references, so missing users are
 * returned as null names rather than dropped.
 */
export async function listOwnerAudit(
  options: { limit?: number; offset?: number } = {}
): Promise<OwnerAuditEntry[]> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? OWNER_AUDIT_PAGE_SIZE), 1), OWNER_AUDIT_MAX_LIMIT);
  const offset = Math.max(Math.trunc(options.offset ?? 0), 0);
  const rows = await db
    .select()
    .from(ownerAuditLog)
    .orderBy(desc(ownerAuditLog.createdAt), desc(ownerAuditLog.id))
    .limit(limit)
    .offset(offset);
  const ids = new Set<string>();
  for (const row of rows) {
    ids.add(row.actorId);
    if (row.targetUserId) ids.add(row.targetUserId);
  }
  const people = ids.size
    ? await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(inArray(users.id, [...ids]))
    : [];
  const byId = new Map(people.map((person) => [person.id, person]));
  return rows.map((row) => {
    const actor = byId.get(row.actorId);
    const target = row.targetUserId ? byId.get(row.targetUserId) : undefined;
    return {
      id: row.id,
      action: row.action,
      actorId: row.actorId,
      actorName: actor?.name ?? null,
      actorEmail: actor?.email ?? null,
      targetUserId: row.targetUserId,
      targetName: target?.name ?? null,
      targetEmail: target?.email ?? null,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  });
}
