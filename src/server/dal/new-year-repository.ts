import { and, eq, isNull, lt, lte, or, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import {
  campaignCopyVariant,
  isValidTimezone,
  isNewYearCampaignEnabled,
  isWithinNewYearCampaignWindow,
  NEW_YEAR_CAMPAIGN_ID,
  NEW_YEAR_PUSH_LEASE_MS,
  NEW_YEAR_PUSH_MAX_ATTEMPTS,
  newYearCampaignCopy,
  newYearPushBackoffMs,
  type NewYearCampaignChoice,
  type NewYearCampaignResponse,
} from "@/domain/new-year-campaign";
import { localDateForInstant } from "@/domain/schedule";
import { db } from "@/server/db";
import {
  newYearCampaignStates,
  newYearPushDeliveries,
  users,
  type NewYearCampaignStateRow,
  type NewYearPushDeliveryRow,
} from "@/server/db/schema";

/**
 * ETHOS 2027 New Year campaign state repository.
 *
 * Every read/write is user-scoped and idempotent. Rows are created lazily on
 * the first eligible request, so users outside the window never accumulate
 * campaign rows. A deferral only suppresses the welcome modal for the local
 * day it was chosen; on a later local day inside the window the campaign is
 * eligible again (the `deferred` flag stays stored for banner/state history
 * until the user responds or the window closes).
 */

export { campaignCopyVariant };

async function getUserTimezone(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? row.timezone : null;
}

/**
 * Resolves the user's local date strictly. An invalid saved timezone is never
 * treated as UTC: it logs an actionable diagnostic (userId + timezone only) and
 * returns null so the campaign is ineligible and no state row is written.
 */
async function resolveUserLocalDate(
  userId: string,
  now: Date
): Promise<{ timezone: string; today: string } | null> {
  const timezone = await getUserTimezone(userId);
  if (timezone === null) return null;
  if (!isValidTimezone(timezone)) {
    console.warn(
      `[new-year-campaign] user ${userId} has invalid timezone ${JSON.stringify(timezone)}; skipping`
    );
    return null;
  }
  return { timezone, today: localDateForInstant(now, timezone, 0) };
}

export async function getCampaignState(
  userId: string
): Promise<NewYearCampaignStateRow | null> {
  const [row] = await db
    .select()
    .from(newYearCampaignStates)
    .where(
      and(
        eq(newYearCampaignStates.userId, userId),
        eq(newYearCampaignStates.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    )
    .limit(1);
  return row ?? null;
}

/** Creates the user's campaign row if absent and returns it. */
export async function ensureCampaignState(
  userId: string,
  now: Date = new Date()
): Promise<NewYearCampaignStateRow> {
  const existing = await getCampaignState(userId);
  if (existing) return existing;

  await db
    .insert(newYearCampaignStates)
    .values({
      userId,
      campaignId: NEW_YEAR_CAMPAIGN_ID,
      firstImpressionAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: newYearCampaignStates.userId });

  const row = await getCampaignState(userId);
  if (!row) throw new Error("Could not create new-year campaign state.");
  return row;
}

export async function acknowledgeCampaign(
  userId: string,
  now: Date = new Date()
): Promise<NewYearCampaignStateRow> {
  await ensureCampaignState(userId, now);
  await db
    .update(newYearCampaignStates)
    .set({
      acknowledged: true,
      deferred: false,
      deferredAt: null,
      lastShownAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(newYearCampaignStates.userId, userId),
        eq(newYearCampaignStates.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    );
  const row = await getCampaignState(userId);
  if (!row) throw new Error("Could not acknowledge new-year campaign.");
  return row;
}

export async function deferCampaign(
  userId: string,
  now: Date = new Date()
): Promise<NewYearCampaignStateRow> {
  await ensureCampaignState(userId, now);
  await db
    .update(newYearCampaignStates)
    .set({
      deferred: true,
      deferredAt: now,
      lastShownAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(newYearCampaignStates.userId, userId),
        eq(newYearCampaignStates.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    );
  const row = await getCampaignState(userId);
  if (!row) throw new Error("Could not defer new-year campaign.");
  return row;
}

export async function markShown(
  userId: string,
  now: Date = new Date()
): Promise<NewYearCampaignStateRow> {
  await ensureCampaignState(userId, now);
  await db
    .update(newYearCampaignStates)
    .set({ lastShownAt: now, updatedAt: now })
    .where(
      and(
        eq(newYearCampaignStates.userId, userId),
        eq(newYearCampaignStates.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    );
  const row = await getCampaignState(userId);
  if (!row) throw new Error("Could not update new-year campaign.");
  return row;
}

async function ensurePushDeliveryRow(userId: string, now: Date): Promise<void> {
  await db
    .insert(newYearPushDeliveries)
    .values({
      userId,
      campaignId: NEW_YEAR_CAMPAIGN_ID,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({
      target: [newYearPushDeliveries.userId, newYearPushDeliveries.campaignId],
    });
}

/** Returns the user's push delivery row, if one has ever been created. */
export async function getPushDelivery(
  userId: string
): Promise<NewYearPushDeliveryRow | null> {
  const [row] = await db
    .select()
    .from(newYearPushDeliveries)
    .where(
      and(
        eq(newYearPushDeliveries.userId, userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    )
    .limit(1);
  return row ?? null;
}

/**
 * Marks push delivery complete in the delivery table only; never creates or
 * touches the in-app campaign state row (push delivery is not an in-app
 * impression).
 */
export async function markPushDelivered(
  userId: string,
  now: Date = new Date()
): Promise<NewYearPushDeliveryRow> {
  await ensurePushDeliveryRow(userId, now);
  await db
    .update(newYearPushDeliveries)
    .set({
      delivered: true,
      deliveredAt: now,
      claimToken: null,
      claimedAt: null,
      claimExpiresAt: null,
      nextAttemptAt: null,
      lastFailure: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(newYearPushDeliveries.userId, userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    );
  const row = await getPushDelivery(userId);
  if (!row) throw new Error("Could not mark new-year push delivered.");
  return row;
}

/**
 * Atomically claims push delivery for a user and returns a unique lease token,
 * or null when the delivery is already complete, actively claimed, in backoff,
 * or has exhausted its attempts. Expired claims (`claim_expires_at <= now`) are
 * reclaimable. The lease is longer than a dispatcher run but shorter than the
 * 15-minute schedule interval, so crashed claims recover without maintenance.
 */
export async function claimPushDelivery(
  userId: string,
  now: Date = new Date(),
  options?: { leaseMs?: number }
): Promise<string | null> {
  const leaseMs = options?.leaseMs ?? NEW_YEAR_PUSH_LEASE_MS;
  await ensurePushDeliveryRow(userId, now);
  const token = ulid();
  const claimed = await db
    .update(newYearPushDeliveries)
    .set({
      claimToken: token,
      claimedAt: now,
      claimExpiresAt: new Date(now.getTime() + leaseMs),
      lastAttemptAt: now,
      attemptCount: sql`${newYearPushDeliveries.attemptCount} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(newYearPushDeliveries.userId, userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID),
        eq(newYearPushDeliveries.delivered, false),
        or(
          isNull(newYearPushDeliveries.claimExpiresAt),
          lte(newYearPushDeliveries.claimExpiresAt, now)
        ),
        or(
          isNull(newYearPushDeliveries.nextAttemptAt),
          lte(newYearPushDeliveries.nextAttemptAt, now)
        ),
        lt(newYearPushDeliveries.attemptCount, NEW_YEAR_PUSH_MAX_ATTEMPTS)
      )
    )
    .returning({ id: newYearPushDeliveries.id });
  return claimed.length > 0 ? token : null;
}

/**
 * Marks delivery complete only if the caller still owns the active claim.
 * A stale or mismatched token can never finalize a newer claim.
 */
export async function finalizePushDelivery(
  userId: string,
  claimToken: string,
  now: Date = new Date()
): Promise<boolean> {
  const updated = await db
    .update(newYearPushDeliveries)
    .set({
      delivered: true,
      deliveredAt: now,
      claimToken: null,
      claimedAt: null,
      claimExpiresAt: null,
      nextAttemptAt: null,
      lastFailure: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(newYearPushDeliveries.userId, userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID),
        eq(newYearPushDeliveries.delivered, false),
        eq(newYearPushDeliveries.claimToken, claimToken)
      )
    )
    .returning({ id: newYearPushDeliveries.id });
  return updated.length > 0;
}

/**
 * Releases a failed claim only if the caller still owns it. Defaults to the
 * exponential backoff for the current attempt count and stores a short,
 * non-sensitive diagnostic in `last_failure`.
 */
export async function releasePushDelivery(
  userId: string,
  claimToken: string,
  now: Date = new Date(),
  nextAttemptAt?: Date | null,
  lastFailure?: string | null
): Promise<boolean> {
  const [row] = await db
    .select({ attemptCount: newYearPushDeliveries.attemptCount })
    .from(newYearPushDeliveries)
    .where(
      and(
        eq(newYearPushDeliveries.userId, userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID),
        eq(newYearPushDeliveries.delivered, false),
        eq(newYearPushDeliveries.claimToken, claimToken)
      )
    )
    .limit(1);
  if (!row) return false;

  const retryAt =
    nextAttemptAt !== undefined
      ? nextAttemptAt
      : new Date(now.getTime() + newYearPushBackoffMs(Math.max(1, row.attemptCount)));
  const updated = await db
    .update(newYearPushDeliveries)
    .set({
      claimToken: null,
      claimedAt: null,
      claimExpiresAt: null,
      nextAttemptAt: retryAt,
      lastFailure: lastFailure ? lastFailure.slice(0, 500) : null,
      updatedAt: now,
    })
    .where(
      and(
        eq(newYearPushDeliveries.userId, userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID),
        eq(newYearPushDeliveries.delivered, false),
        eq(newYearPushDeliveries.claimToken, claimToken)
      )
    )
    .returning({ id: newYearPushDeliveries.id });
  return updated.length > 0;
}

/** True when the user exists and their local date is inside the campaign window. */
export async function isCampaignActive(
  userId: string,
  now: Date = new Date()
): Promise<boolean> {
  const local = await resolveUserLocalDate(userId, now);
  if (!local) return false;
  return isWithinNewYearCampaignWindow(local.today);
}

/**
 * Resolves the campaign payload for the authenticated user. When the flag is
 * enabled and the user's local date is in the window, a missing state row is
 * created with firstImpressionAt = now and the welcome is treated as unread.
 * A deferral chosen on an earlier local day expires so the campaign is
 * eligible again on a later session during the window. An invalid saved
 * timezone is ineligible and creates no state row.
 */
export async function getCampaignOverview(
  userId: string,
  now: Date = new Date()
): Promise<NewYearCampaignResponse> {
  const enabled = isNewYearCampaignEnabled();
  const local = await resolveUserLocalDate(userId, now);
  const today = local?.today ?? "";
  const eligible = enabled && local !== null && isWithinNewYearCampaignWindow(local.today);

  let state = await getCampaignState(userId);

  if (eligible && local) {
    if (!state) {
      state = await ensureCampaignState(userId, now);
    }
    if (state.deferred && state.deferredAt) {
      const deferredDate = localDateForInstant(state.deferredAt, local.timezone, 0);
      if (deferredDate < local.today) {
        await db
          .update(newYearCampaignStates)
          .set({ deferred: false, deferredAt: null, updatedAt: now })
          .where(
            and(
              eq(newYearCampaignStates.userId, userId),
              eq(newYearCampaignStates.campaignId, NEW_YEAR_CAMPAIGN_ID)
            )
          );
        state = await getCampaignState(userId);
      }
    }
    if (state && !state.acknowledged && !state.deferred) {
      state = await markShown(userId, now);
    }
  }

  return {
    eligible,
    acknowledged: Boolean(state?.acknowledged),
    deferred: Boolean(state?.deferred),
    firstImpressionAt: state?.firstImpressionAt
      ? state.firstImpressionAt.toISOString()
      : null,
    copy: newYearCampaignCopy(today),
  };
}

/**
 * Applies a welcome response. The flag, valid timezone and local window gate
 * all writes, so a disabled, expired or invalid-timezone campaign never mutates
 * state. Repeated calls are idempotent.
 */
export async function respondToCampaign(
  userId: string,
  choice: NewYearCampaignChoice,
  now: Date = new Date()
): Promise<NewYearCampaignResponse> {
  if (!isNewYearCampaignEnabled()) return getCampaignOverview(userId, now);
  const local = await resolveUserLocalDate(userId, now);
  if (!local || !isWithinNewYearCampaignWindow(local.today)) {
    return getCampaignOverview(userId, now);
  }

  if (choice === "primary") {
    await acknowledgeCampaign(userId, now);
  } else {
    await deferCampaign(userId, now);
  }
  return getCampaignOverview(userId, now);
}

export const newYearRepository = {
  getCampaignState,
  ensureCampaignState,
  acknowledgeCampaign,
  deferCampaign,
  markShown,
  getPushDelivery,
  markPushDelivered,
  claimPushDelivery,
  finalizePushDelivery,
  releasePushDelivery,
  isCampaignActive,
  getCampaignOverview,
  respondToCampaign,
};
