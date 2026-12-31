import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { newYearPushDeliveries, pushSubscriptions, users } from "@/server/db/schema";
import {
  isValidTimezone,
  isNewYearCampaignEnabled,
  isNewYearPushDateEligible,
  isWithinNewYearCampaignWindow,
  NEW_YEAR_CAMPAIGN_ID,
  NEW_YEAR_PUSH_MAX_ATTEMPTS,
  NEW_YEAR_PUSH_START,
  NEW_YEAR_PUSH_BODY,
  NEW_YEAR_PUSH_TITLE,
  NEW_YEAR_PUSH_URL,
} from "@/domain/new-year-campaign";
import { localDateForInstant } from "@/domain/schedule";
import { newYearRepository } from "@/server/dal/new-year-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import {
  isPushDeliveryConfigured,
  isPushKeysValid,
  PUSH_SEND_TIMEOUT_MS,
  sendToSubscription,
  type ReminderPushSendResult,
} from "@/server/push";

export const NEW_YEAR_PUSH_BATCH_SIZE = 200;
export const NEW_YEAR_PUSH_TIME_BUDGET_MS = 45_000;
export const NEW_YEAR_PUSH_SEND_TIMEOUT_MS = PUSH_SEND_TIMEOUT_MS;

export type NewYearPushFailure =
  | "disabled"
  | "not_configured"
  | "outside_window"
  | "before_push_start"
  | "no_subscription"
  | "already_delivered"
  | "invalid_timezone"
  | "claim_unavailable"
  | "claim_lost"
  | "error";

export interface NewYearPushOutcome {
  delivered: boolean;
  failure?: NewYearPushFailure;
  attempted?: number;
  succeeded?: number;
  endpoint?: string;
  detail?: string;
  results?: ReminderPushSendResult[];
}

export interface NewYearPushDispatchResult {
  delivered: number;
  skipped: number;
  status: "ok" | "disabled" | "not_configured";
  processed?: number;
  remaining?: number;
  hasMore?: boolean;
}

function newYearPushPayload(): string {
  return JSON.stringify({
    title: NEW_YEAR_PUSH_TITLE,
    body: NEW_YEAR_PUSH_BODY,
    data: { url: NEW_YEAR_PUSH_URL },
  });
}

/**
 * Sends the ETHOS 2027 New Year announcement push to one user's registered
 * devices. Gated by the campaign flag, VAPID configuration, the user's local
 * campaign window and local push start (never before local 2027-01-01), a valid
 * saved timezone, and a valid subscription.
 *
 * Delivery uses a recoverable lease claim (`claim_token` + 5-minute expiry) in
 * `new_year_push_deliveries`; push-only state never creates an in-app campaign
 * state row. Every device is attempted with `Promise.allSettled` and a
 * per-send timeout: at least one confirmed success finalizes the claim, while
 * zero successes release it with exponential backoff so a later run retries.
 * A crash after provider acceptance but before finalization can cause a
 * duplicate send on reclaim — delivery is at-least-once, not exactly-once.
 * 404/410 subscriptions are cleaned up by `sendToSubscription`; cleanup
 * failures are reported as failed results and never mask another success.
 */
export async function deliverNewYearPush(
  userId: string,
  now: Date = new Date(),
  options?: { sendTimeoutMs?: number }
): Promise<NewYearPushOutcome> {
  if (!isNewYearCampaignEnabled()) return { delivered: false, failure: "disabled" };
  if (!isPushDeliveryConfigured()) return { delivered: false, failure: "not_configured" };

  let timezone: string;
  try {
    const profile = await workspaceRepository.getProfile(userId);
    timezone = profile.timezone;
  } catch {
    return { delivered: false, failure: "outside_window" };
  }
  if (!isValidTimezone(timezone)) {
    console.warn(
      `[campaign-push] skipping user ${userId}: invalid timezone ${JSON.stringify(timezone)}`
    );
    return { delivered: false, failure: "invalid_timezone" };
  }
  const today = localDateForInstant(now, timezone, 0);
  if (today < NEW_YEAR_PUSH_START) {
    return { delivered: false, failure: "before_push_start" };
  }
  if (!isWithinNewYearCampaignWindow(today)) {
    return { delivered: false, failure: "outside_window" };
  }

  const existing = await newYearRepository.getPushDelivery(userId);
  if (existing?.delivered) return { delivered: false, failure: "already_delivered" };

  const subscriptions = await workspaceRepository.listPushSubscriptions(userId);
  const usable = subscriptions.filter((subscription) => isPushKeysValid(subscription.keys));
  if (usable.length === 0) return { delivered: false, failure: "no_subscription" };

  const claimToken = await newYearRepository.claimPushDelivery(userId, now);
  if (!claimToken) {
    const latest = await newYearRepository.getPushDelivery(userId);
    return {
      delivered: false,
      failure: latest?.delivered ? "already_delivered" : "claim_unavailable",
    };
  }

  const payload = newYearPushPayload();
  const sendTimeoutMs = options?.sendTimeoutMs ?? NEW_YEAR_PUSH_SEND_TIMEOUT_MS;
  const settled = await Promise.allSettled(
    usable.map((subscription) =>
      sendToSubscription(userId, subscription, payload, { timeoutMs: sendTimeoutMs })
    )
  );
  const results: ReminderPushSendResult[] = settled.map((entry, index) => {
    if (entry.status === "fulfilled") return entry.value;
    return {
      endpoint: usable[index]?.endpoint ?? "unknown",
      ok: false,
      detail:
        entry.reason instanceof Error ? entry.reason.message : "Unexpected send error.",
    };
  });
  const succeeded = results.filter((result) => result.ok);
  const detail = results
    .map((result) => `${result.endpoint}: ${result.ok ? "ok" : result.detail ?? "failed"}`)
    .join(" | ");

  if (succeeded.length === 0) {
    // Short diagnostic without endpoint URLs, capped by the repository.
    const failureDiagnostic = results
      .map((result) => (result.ok ? "ok" : result.detail ?? "failed"))
      .join(" | ");
    const released = await newYearRepository.releasePushDelivery(
      userId,
      claimToken,
      now,
      undefined,
      failureDiagnostic
    );
    if (!released) {
      return {
        delivered: false,
        failure: "claim_lost",
        attempted: results.length,
        succeeded: 0,
        endpoint: results[0]?.endpoint,
        detail,
        results,
      };
    }
    return {
      delivered: false,
      failure: "error",
      attempted: results.length,
      succeeded: 0,
      endpoint: results[0]?.endpoint,
      detail,
      results,
    };
  }

  const finalized = await newYearRepository.finalizePushDelivery(userId, claimToken, now);
  if (!finalized) {
    return {
      delivered: false,
      failure: "claim_lost",
      attempted: results.length,
      succeeded: succeeded.length,
      endpoint: succeeded[0]?.endpoint,
      detail,
      results,
    };
  }

  return {
    delivered: true,
    endpoint: succeeded[0]?.endpoint,
    attempted: results.length,
    succeeded: succeeded.length,
    detail,
    results,
  };
}

/**
 * Cron dispatcher for the campaign announcement. Requires the campaign flag
 * and VAPID keys; when either is missing it dispatches nothing and reports why.
 * Runs on a schedule with no global UTC push time: it filters out ineligible
 * (invalid timezone, outside the user's local window or before local
 * 2027-01-01), delivered, actively claimed, backed-off, exhausted-attempt and
 * invalid-key users before batching. Candidates are ordered deterministically
 * with fresh users before retries so failing users cannot pin the batch head;
 * each user is processed under a wall-clock time budget that reserves one
 * send-timeout window, and per-user failures are isolated. Delivery is
 * at-least-once: expired claims are reclaimed automatically on a later run.
 */
export async function deliverDueNewYearPush(
  now: Date = new Date(),
  options?: { batchSize?: number; timeBudgetMs?: number; sendTimeoutMs?: number }
): Promise<NewYearPushDispatchResult> {
  if (!isNewYearCampaignEnabled()) {
    return { delivered: 0, skipped: 0, status: "disabled" };
  }
  if (!isPushDeliveryConfigured()) {
    return { delivered: 0, skipped: 0, status: "not_configured" };
  }

  const rows = await db
    .select({
      userId: pushSubscriptions.userId,
      keys: pushSubscriptions.keys,
      timezone: users.timezone,
      delivered: newYearPushDeliveries.delivered,
      claimExpiresAt: newYearPushDeliveries.claimExpiresAt,
      nextAttemptAt: newYearPushDeliveries.nextAttemptAt,
      attemptCount: newYearPushDeliveries.attemptCount,
    })
    .from(pushSubscriptions)
    .leftJoin(users, eq(users.id, pushSubscriptions.userId))
    .leftJoin(
      newYearPushDeliveries,
      and(
        eq(newYearPushDeliveries.userId, pushSubscriptions.userId),
        eq(newYearPushDeliveries.campaignId, NEW_YEAR_CAMPAIGN_ID)
      )
    )
    .orderBy(
      sql`COALESCE(${newYearPushDeliveries.attemptCount}, 0) ASC`,
      sql`COALESCE(${newYearPushDeliveries.nextAttemptAt}, 0) ASC`,
      asc(pushSubscriptions.userId)
    );

  interface UserCandidateState {
    timezone: string | null;
    delivered: boolean;
    claimExpiresAt: Date | null;
    nextAttemptAt: Date | null;
    attemptCount: number;
    hasValidKeys: boolean;
  }
  const byUser = new Map<string, UserCandidateState>();
  for (const row of rows) {
    const validKeys = isPushKeysValid(row.keys);
    const existing = byUser.get(row.userId);
    if (existing) {
      existing.hasValidKeys = existing.hasValidKeys || validKeys;
      continue;
    }
    byUser.set(row.userId, {
      timezone: row.timezone ?? null,
      delivered: Boolean(row.delivered),
      claimExpiresAt: row.claimExpiresAt ?? null,
      nextAttemptAt: row.nextAttemptAt ?? null,
      attemptCount: row.attemptCount ?? 0,
      hasValidKeys: validKeys,
    });
  }

  const candidates: Array<{
    userId: string;
    attemptCount: number;
    nextAttemptAt: number;
  }> = [];
  let skipped = 0;
  const nowMs = now.getTime();
  for (const [userId, state] of byUser) {
    if (!state.hasValidKeys) {
      skipped += 1;
      continue;
    }
    if (!isValidTimezone(state.timezone)) {
      console.warn(
        `[campaign-push] skipping user ${userId}: invalid timezone ${JSON.stringify(state.timezone)}`
      );
      skipped += 1;
      continue;
    }
    const today = localDateForInstant(now, state.timezone, 0);
    if (!isNewYearPushDateEligible(today)) {
      skipped += 1;
      continue;
    }
    if (state.delivered) {
      skipped += 1;
      continue;
    }
    if (state.claimExpiresAt && state.claimExpiresAt.getTime() > nowMs) {
      skipped += 1;
      continue;
    }
    if (state.nextAttemptAt && state.nextAttemptAt.getTime() > nowMs) {
      skipped += 1;
      continue;
    }
    if (state.attemptCount >= NEW_YEAR_PUSH_MAX_ATTEMPTS) {
      skipped += 1;
      continue;
    }
    candidates.push({
      userId,
      attemptCount: state.attemptCount,
      nextAttemptAt: state.nextAttemptAt?.getTime() ?? 0,
    });
  }
  candidates.sort(
    (a, b) =>
      a.attemptCount - b.attemptCount ||
      a.nextAttemptAt - b.nextAttemptAt ||
      a.userId.localeCompare(b.userId)
  );

  const batchSize =
    options?.batchSize !== undefined && options.batchSize > 0
      ? options.batchSize
      : NEW_YEAR_PUSH_BATCH_SIZE;
  const timeBudgetMs = options?.timeBudgetMs ?? NEW_YEAR_PUSH_TIME_BUDGET_MS;
  const sendTimeoutMs = options?.sendTimeoutMs ?? NEW_YEAR_PUSH_SEND_TIMEOUT_MS;

  const batch = candidates.slice(0, batchSize);
  const remainingCandidates = candidates.length - batch.length;
  // Deferred candidates are accounted for as skipped so every user with a
  // subscription is counted exactly once (delivered + skipped === users).
  skipped += remainingCandidates;

  const startedAt = Date.now();
  let processed = 0;
  let delivered = 0;
  let remaining = remainingCandidates;
  for (const candidate of batch) {
    // Reserve one full send-timeout window before starting another user so the
    // function budget is never exhausted by a stalled send.
    if (Date.now() - startedAt + sendTimeoutMs > timeBudgetMs) break;
    processed += 1;
    try {
      const outcome = await deliverNewYearPush(candidate.userId, now, { sendTimeoutMs });
      if (outcome.delivered) delivered += 1;
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  const unprocessed = batch.length - processed;
  remaining += unprocessed;
  skipped += unprocessed;
  return {
    delivered,
    skipped,
    status: "ok",
    processed,
    remaining,
    hasMore: remaining > 0,
  };
}
