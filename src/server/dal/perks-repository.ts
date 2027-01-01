import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { LibsqlError } from "@libsql/client";
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import {
  PERK_DURATION_DAYS,
  RESOLVE_GRANT_MAX,
  RESOLVE_GRANT_MIN,
  perkDefinition,
  perkExpiry,
  perkGrantState,
  type PerkGrantState,
  type PerkKind,
} from "@/domain/perks";
import { localDateForInstant, parseDateKey } from "@/domain/schedule";
import {
  db,
  ownerAuditLog,
  resolveTransactions,
  userPerks,
  users,
  type AppTransaction,
  type UserPerkRow,
} from "@/server/db";
import { DalError, NotFoundError, ValidationError } from "./errors";
import { recordOwnerAudit } from "./owner-audit";
import { ensureDefaultRuleVersion, findActiveRule, recomputeWallet } from "./resolve-repository";

/**
 * Owner-granted perks (migration 0043).
 *
 * Perks are recorded entitlements: no feature enforces them yet. The single
 * exception is Resolve Currency, whose grant appends a real ledger adjustment
 * and rebuilds the wallet projection in the same transaction. Revocation
 * stamps the row and never deletes it, so expired and revoked grants remain
 * listed as history.
 */

export interface PerkGrantView {
  id: string;
  userId: string;
  perkKey: string;
  perkKind: PerkKind;
  label: string;
  description: string;
  reason: string | null;
  grantedBy: string;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  resolveAmount: number | null;
  resolveTxId: string | null;
  state: PerkGrantState;
}

export interface PerkGrantWithUser extends PerkGrantView {
  userName: string;
  userEmail: string;
}

const PERK_GRANT_HISTORY_LIMIT = 100;
const PERK_GRANT_HISTORY_MAX_LIMIT = 500;
const MAX_REASON_LENGTH = 500;

function normalizeReason(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim() ?? "";
  if (trimmed.length > MAX_REASON_LENGTH) {
    throw new ValidationError("Reason must be 500 characters or fewer.");
  }
  return trimmed.length ? trimmed : null;
}

export function toPerkGrantView(row: UserPerkRow, at: Date): PerkGrantView {
  const definition = perkDefinition(row.perkKey);
  return {
    id: row.id,
    userId: row.userId,
    perkKey: row.perkKey,
    perkKind: row.perkKind,
    label: definition?.label ?? row.perkKey,
    description: definition?.description ?? "",
    reason: row.reason,
    grantedBy: row.grantedBy,
    grantedAt: row.grantedAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    revokedBy: row.revokedBy,
    revokeReason: row.revokeReason,
    resolveAmount: row.resolveAmount,
    resolveTxId: row.resolveTxId,
    state: perkGrantState(row, at),
  };
}

async function requireResolveLaunch(tx: AppTransaction, now: Date, timezone: string) {
  let date: string;
  try {
    date = localDateForInstant(now, timezone);
  } catch {
    throw new DalError(
      "The recipient needs a valid time zone before you can grant Resolve.",
      "INVALID_RECIPIENT_TIMEZONE",
      409
    );
  }

  // The environment can seed an empty table only. Never bypass a stored rule.
  await ensureDefaultRuleVersion(tx);
  const rule = await findActiveRule(tx, date);
  if (rule) {
    try {
      // The database compares text; malformed dates can still sort before today.
      parseDateKey(rule.effectiveFromDate);
      if (rule.effectiveUntilDate !== null) parseDateKey(rule.effectiveUntilDate);
      return;
    } catch {
      // Invalid stored dates are equivalent to having no eligible rule.
    }
  }
  throw new DalError(
    "Resolve is not available for this account yet. Check the launch date and the recipient’s local date.",
    "RESOLVE_NOT_AVAILABLE",
    409
  );
}

// libSQL's write transactions use BEGIN IMMEDIATE. A competing SQLite writer
// can get BUSY before it can read the winner's row. Retry only keyed intents.
async function grantTransaction<T>(keyed: boolean, write: (tx: AppTransaction) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(write);
    } catch (error) {
      const cause =
        error instanceof Error && error.cause instanceof LibsqlError ? error.cause : error;
      if (!keyed || !(cause instanceof LibsqlError) || cause.code !== "SQLITE_BUSY") throw error;
      if (attempt === 3) {
        throw new DalError("Another grant is in progress. Retry this request.", "GRANT_BUSY", 409);
      }
      await delay(10 * 2 ** attempt);
    }
  }
}

function grantKeyConflict() {
  return new DalError(
    "This request was already used for a different grant. Start a new grant instead.",
    "IDEMPOTENCY_KEY_REUSE",
    409
  );
}

function keyedGrantId(actorId: string, rawKey: string | null) {
  const key = rawKey?.trim();
  if (!key || !/^[A-Za-z0-9._:-]{1,200}$/.test(key)) {
    throw new ValidationError("Invalid grant request. Reload the page and try again.");
  }
  // Scope the primary key to the owner, never the target or payload: changing
  // either must conflict, not mint a second grant. Store no raw request key.
  return createHash("sha256").update(JSON.stringify(["perk-grant", actorId, key])).digest("hex");
}

// Grants cascade with their recipient, but the audit marker survives.
// Neither the new target nor a time window can scope a consumed key.
function grantAuditMarker(actorId: string, perkId: string) {
  return and(
    eq(ownerAuditLog.actorId, actorId),
    eq(ownerAuditLog.action, "perk_granted"),
    sql`case when json_valid(${ownerAuditLog.metadata})
        then json_extract(${ownerAuditLog.metadata}, '$.perkId') end = ${perkId}`
  );
}

/** A single read snapshot. A not_found result cannot rule out an in-flight POST. */
export async function reconcilePerkGrant(actorId: string, key: string | null) {
  const perkId = keyedGrantId(actorId, key);
  const row = await db.get<{ status: "committed" | "consumed" | "not_found" }>(sql`
    select case
      when exists (select 1 from ${userPerks}
        where ${userPerks.id} = ${perkId} and ${userPerks.grantedBy} = ${actorId}) then 'committed'
      when exists (select 1 from ${ownerAuditLog}
        where ${grantAuditMarker(actorId, perkId)}) then 'consumed'
      else 'not_found'
    end as status
  `);
  return row.status;
}

/** Trusted unkeyed callers create a fresh grant per call. HTTP currency grants must be keyed. */
export async function grantPerk(input: {
  userId: string;
  perkKey: string;
  durationDays: number | null;
  reason?: string | null;
  amount?: number | null;
  actorId: string;
  idempotencyKey?: string | null;
}): Promise<PerkGrantView & { replayed?: boolean }> {
  const definition = perkDefinition(input.perkKey);
  if (!definition) throw new ValidationError("Unknown perk.");
  if (
    input.durationDays !== null &&
    !(PERK_DURATION_DAYS as readonly number[]).includes(input.durationDays)
  ) {
    throw new ValidationError("Duration must be 7, 30 or 90 days, or permanent.");
  }
  const reason = normalizeReason(input.reason);

  let resolveAmount: number | null = null;
  if (definition.kind === "resolve") {
    const amount = input.amount;
    if (
      amount == null ||
      !Number.isInteger(amount) ||
      amount < RESOLVE_GRANT_MIN ||
      amount > RESOLVE_GRANT_MAX
    ) {
      throw new ValidationError("Resolve amount must be a whole number between 1 and 10000.");
    }
    resolveAmount = amount;
  }

  const key = input.idempotencyKey;
  const perkId = key == null ? ulid() : keyedGrantId(input.actorId, key);

  return grantTransaction(Boolean(key), async (tx) => {
    const now = new Date();
    if (key) {
      const [existing] = await tx.select().from(userPerks).where(eq(userPerks.id, perkId)).limit(1);
      if (existing) {
        const expiry = perkExpiry(existing.grantedAt, input.durationDays);
        if (
          existing.grantedBy !== input.actorId ||
          existing.userId !== input.userId ||
          existing.perkKey !== definition.key ||
          existing.resolveAmount !== resolveAmount ||
          existing.reason !== reason ||
          existing.expiresAt?.getTime() !== expiry?.getTime()
        ) {
          throw grantKeyConflict();
        }
        return { ...toPerkGrantView(existing, now), replayed: true };
      }

      const [consumed] = await tx
        .select({ found: sql`1` })
        .from(ownerAuditLog)
        .where(grantAuditMarker(input.actorId, perkId))
        .limit(1);
      if (consumed) throw grantKeyConflict();
    }

    const [target] = await tx
      .select({ timezone: users.timezone })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (!target) throw new NotFoundError("Account not found.");
    const timezone = target.timezone?.trim() ?? "";
    if (definition.kind === "resolve") await requireResolveLaunch(tx, now, timezone);

    const txId = definition.kind === "resolve" ? ulid() : null;
    const [grant] = await tx
      .insert(userPerks)
      .values({
        id: perkId,
        userId: input.userId,
        perkKey: definition.key,
        perkKind: definition.kind,
        reason,
        grantedBy: input.actorId,
        grantedAt: now,
        expiresAt: perkExpiry(now, input.durationDays),
        resolveAmount,
        resolveTxId: txId,
      })
      .returning();
    if (!grant) throw new Error("Could not record the perk grant.");

    if (definition.kind === "resolve" && resolveAmount !== null && txId !== null) {
      // Resolve Currency is real currency, not a display-only number: the grant
      // appends a ledger adjustment and rebuilds the wallet projection from the
      // append-only ledger in the same transaction.
      await tx.insert(resolveTransactions).values({
        id: txId,
        userId: input.userId,
        kind: "adjustment",
        amountResolve: resolveAmount,
        habitId: null,
        habitDate: null,
        timezone,
        source: "owner_perk",
        ruleVersion: null,
        completionAwardId: null,
        referenceTxId: null,
        idempotencyKey: `perk-grant:${perkId}`,
        reason: "perk_grant",
        metadata: { perkId, perkKey: definition.key, grantedBy: input.actorId },
        createdAt: now,
      });
      await recomputeWallet(input.userId, tx);
    }

    await recordOwnerAudit({
      actorId: input.actorId,
      action: "perk_granted",
      targetUserId: input.userId,
      metadata: {
        perkId,
        perkKey: definition.key,
        perkKind: definition.kind,
        durationDays: input.durationDays,
        resolveAmount,
        reason,
      },
      executor: tx,
    });
    return toPerkGrantView(grant, now);
  });
}

export async function revokePerk(input: {
  perkId: string;
  actorId: string;
  reason?: string | null;
}): Promise<PerkGrantView> {
  const reason = normalizeReason(input.reason);
  const [existing] = await db
    .select()
    .from(userPerks)
    .where(eq(userPerks.id, input.perkId))
    .limit(1);
  if (!existing) throw new NotFoundError("Perk grant not found.");
  if (existing.revokedAt != null) throw new ValidationError("This perk grant is already revoked.");

  const now = new Date();
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(userPerks)
      .set({ revokedAt: now, revokedBy: input.actorId, revokeReason: reason })
      .where(and(eq(userPerks.id, input.perkId), isNull(userPerks.revokedAt)))
      .returning();
    if (!updated) throw new ValidationError("This perk grant is already revoked.");

    // Revoking never touches `resolve_transactions` or the wallet: a Resolve
    // Currency grant already wrote a real ledger adjustment, and that stays.
    // Revoked rows are kept as history rather than deleted.
    await recordOwnerAudit({
      actorId: input.actorId,
      action: "perk_revoked",
      targetUserId: updated.userId,
      metadata: { perkId: input.perkId, perkKey: updated.perkKey, reason },
      executor: tx,
    });
    return updated;
  });

  return toPerkGrantView(row, now);
}

export async function getPerkGrant(
  perkId: string,
  at: Date = new Date()
): Promise<PerkGrantView | null> {
  const [row] = await db.select().from(userPerks).where(eq(userPerks.id, perkId)).limit(1);
  return row ? toPerkGrantView(row, at) : null;
}

/** Every grant for the account (active, expired and revoked), newest first. */
export async function listPerksForUser(
  userId: string,
  at: Date = new Date()
): Promise<PerkGrantView[]> {
  const rows = await db
    .select()
    .from(userPerks)
    .where(eq(userPerks.userId, userId))
    .orderBy(desc(userPerks.grantedAt), desc(userPerks.id));
  return rows.map((row) => toPerkGrantView(row, at));
}

function grantStateFilter(state: PerkGrantState, at: Date) {
  if (state === "revoked") return isNotNull(userPerks.revokedAt);
  return and(
    isNull(userPerks.revokedAt),
    state === "expired"
      ? lte(userPerks.expiresAt, at)
      : or(isNull(userPerks.expiresAt), gt(userPerks.expiresAt, at))
  );
}

/** Active grants only: not revoked and not expired at `at`, newest first. */
export async function listActivePerksForUser(
  userId: string,
  at: Date = new Date()
): Promise<PerkGrantView[]> {
  const rows = await db
    .select()
    .from(userPerks)
    .where(and(eq(userPerks.userId, userId), grantStateFilter("active", at)))
    .orderBy(desc(userPerks.grantedAt), desc(userPerks.id));
  return rows.map((row) => toPerkGrantView(row, at));
}

/** Counts across all pages. Pass the same `at` to the corresponding grant list. */
export async function countPerkGrants(options: { userId?: string; at?: Date } = {}) {
  const at = options.at ?? new Date();
  const byState = (state: PerkGrantState) =>
    sql<number>`count(*) filter (where ${grantStateFilter(state, at)})`.mapWith(Number);
  const [counts] = await db
    .select({
      total: count(),
      active: byState("active"),
      expired: byState("expired"),
      revoked: byState("revoked"),
    })
    .from(userPerks)
    .where(options.userId ? eq(userPerks.userId, options.userId) : undefined);
  return counts ?? { total: 0, active: 0, expired: 0, revoked: 0 };
}

/** Owner-console grant list including history, newest first, with account names. */
export async function listPerkGrants(
  options: {
    userId?: string;
    limit?: number;
    offset?: number;
    state?: PerkGrantState | null;
    at?: Date;
  } = {}
): Promise<PerkGrantWithUser[]> {
  const at = options.at ?? new Date();
  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? PERK_GRANT_HISTORY_LIMIT), 1),
    PERK_GRANT_HISTORY_MAX_LIMIT
  );
  const rows = await db
    .select()
    .from(userPerks)
    .where(
      and(
        options.userId ? eq(userPerks.userId, options.userId) : undefined,
        options.state ? grantStateFilter(options.state, at) : undefined
      )
    )
    .orderBy(desc(userPerks.grantedAt), desc(userPerks.id))
    .limit(limit)
    .offset(Math.max(0, Math.trunc(options.offset ?? 0)));
  const userIds = [...new Set(rows.map((row) => row.userId))];
  const people = userIds.length
    ? await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(inArray(users.id, userIds))
    : [];
  const byId = new Map(people.map((person) => [person.id, person]));
  return rows.map((row) => {
    const person = byId.get(row.userId);
    return {
      ...toPerkGrantView(row, at),
      userName: person?.name ?? "",
      userEmail: person?.email ?? "",
    };
  });
}
