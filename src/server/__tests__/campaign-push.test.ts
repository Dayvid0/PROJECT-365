import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-campaign-push-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

const mocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
}));

vi.mock("web-push", () => ({
  sendNotification: mocks.sendNotification,
  setVapidDetails: mocks.setVapidDetails,
}));

import {
  NEW_YEAR_PUSH_BODY,
  NEW_YEAR_PUSH_LEASE_MS,
  NEW_YEAR_PUSH_MAX_ATTEMPTS,
  NEW_YEAR_PUSH_TITLE,
  newYearPushBackoffMs,
} from "@/domain/new-year-campaign";
import {
  deliverDueNewYearPush,
  deliverNewYearPush,
  NEW_YEAR_PUSH_SEND_TIMEOUT_MS,
} from "@/server/campaign-push";
import {
  claimPushDelivery,
  getCampaignOverview,
  getCampaignState,
  getPushDelivery,
} from "@/server/dal/new-year-repository";
import { sendToSubscription } from "@/server/push";
import {
  db,
  libsqlClient,
  newYearCampaignStates,
  newYearPushDeliveries,
  pushSubscriptions,
  users,
} from "@/server/db";

const IN_WINDOW = new Date("2027-01-01T12:00:00.000Z");
const OUTSIDE = new Date("2027-01-08T12:00:00.000Z");
const SUBSCRIPTION = {
  endpoint: "https://push.example.test/send/ny-1",
  keys: { p256dh: "p256dh", auth: "auth" },
};

async function createUser(id: string, timezone = "UTC") {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone })
    .onConflictDoNothing();
}

async function addSubscription(
  userId: string,
  endpoint = SUBSCRIPTION.endpoint,
  keys = SUBSCRIPTION.keys
) {
  const now = new Date();
  await db.insert(pushSubscriptions).values({
    userId,
    endpoint,
    keys,
    createdAt: now,
    updatedAt: now,
  });
}

async function subscriptionCount(userId: string) {
  const rows = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));
  return rows.length;
}

function configureCampaignPush() {
  vi.stubEnv("NEW_YEAR_2027_CAMPAIGN_ENABLED", "true");
  vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
  vi.stubEnv("VAPID_SUBJECT", "mailto:ethos@example.test");
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});

beforeEach(async () => {
  vi.unstubAllEnvs();
  mocks.sendNotification.mockReset();
  mocks.setVapidDetails.mockReset();
  mocks.sendNotification.mockResolvedValue(undefined);
  await db.delete(newYearPushDeliveries);
  await db.delete(newYearCampaignStates);
  await db.delete(pushSubscriptions);
  configureCampaignPush();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("new-year campaign push", () => {
  it("sends the approved payload to a valid subscription and records push-only delivery", async () => {
    const userId = "push-valid";
    await createUser(userId);
    await addSubscription(userId);

    const result = await deliverDueNewYearPush(IN_WINDOW);
    expect(result).toEqual({
      delivered: 1,
      skipped: 0,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);

    const [subscriptionArg, payloadArg, optionsArg] = mocks.sendNotification.mock.calls[0] ?? [];
    expect(subscriptionArg).toMatchObject({ endpoint: SUBSCRIPTION.endpoint });
    expect(optionsArg).toMatchObject({ timeout: NEW_YEAR_PUSH_SEND_TIMEOUT_MS });
    const payload = JSON.parse(String(payloadArg)) as {
      title: string;
      body: string;
      data: { url: string };
    };
    expect(payload.title).toBe(NEW_YEAR_PUSH_TITLE);
    expect(payload.title).toBe("365 new opportunities. ✨");
    expect(payload.body).toBe(NEW_YEAR_PUSH_BODY);
    expect(payload.body).toBe(
      "A fresh year is here. Your next chapter starts with the days ahead. Let's make them count."
    );
    expect(payload.data).toEqual({ url: "/app" });

    const delivery = await getPushDelivery(userId);
    expect(delivery?.delivered).toBe(true);
    expect(delivery?.deliveredAt?.toISOString()).toBe(IN_WINDOW.toISOString());
    expect(delivery?.attemptCount).toBe(1);
    // Push-only delivery never creates an in-app campaign state row.
    expect(await getCampaignState(userId)).toBeNull();
  });

  it("does not dispatch when VAPID is not configured", async () => {
    const userId = "push-no-vapid";
    await createUser(userId);
    await addSubscription(userId);
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");

    const result = await deliverDueNewYearPush(IN_WINDOW);
    expect(result).toEqual({ delivered: 0, skipped: 0, status: "not_configured" });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
    await expect(deliverNewYearPush(userId, IN_WINDOW)).resolves.toMatchObject({
      delivered: false,
      failure: "not_configured",
    });
  });

  it("does not dispatch when the campaign flag is disabled", async () => {
    const userId = "push-flag-off";
    await createUser(userId);
    await addSubscription(userId);
    vi.stubEnv("NEW_YEAR_2027_CAMPAIGN_ENABLED", "false");

    const result = await deliverDueNewYearPush(IN_WINDOW);
    expect(result).toEqual({ delivered: 0, skipped: 0, status: "disabled" });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
    await expect(deliverNewYearPush(userId, IN_WINDOW)).resolves.toMatchObject({
      delivered: false,
      failure: "disabled",
    });
  });

  it("dedupes by completed delivery so retries never resend", async () => {
    const userId = "push-dedupe";
    await createUser(userId);
    await addSubscription(userId);

    expect(await deliverDueNewYearPush(IN_WINDOW)).toEqual({
      delivered: 1,
      skipped: 0,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    const retry = await deliverDueNewYearPush(IN_WINDOW);
    expect(retry).toEqual({
      delivered: 0,
      skipped: 1,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    await expect(deliverNewYearPush(userId, IN_WINDOW)).resolves.toMatchObject({
      delivered: false,
      failure: "already_delivered",
    });
  });

  it("does not send to a user without a subscription", async () => {
    const userId = "push-no-sub";
    await createUser(userId);

    await expect(deliverNewYearPush(userId, IN_WINDOW)).resolves.toMatchObject({
      delivered: false,
      failure: "no_subscription",
    });
    expect(await deliverDueNewYearPush(IN_WINDOW)).toEqual({
      delivered: 0,
      skipped: 0,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("does not send when the recipient's local date is still December 31", async () => {
    const userId = "push-before-start";
    await createUser(userId, "America/New_York");
    await addSubscription(userId);
    // 2027-01-01T02:00:00Z is 2026-12-31 21:00 in New York.
    const now = new Date("2027-01-01T02:00:00.000Z");

    const directResult = await deliverNewYearPush(userId, now);
    expect(directResult).toEqual({ delivered: false, failure: "before_push_start" });

    const dueResult = await deliverDueNewYearPush(now);
    expect(dueResult).toEqual({
      delivered: 0,
      skipped: 1,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
    expect(await getPushDelivery(userId)).toBeNull();
    expect(await getCampaignState(userId)).toBeNull();

    // December 31 is in-app eligible with the approaching-year copy even though
    // push delivery never starts before local January 1.
    const overview = await getCampaignOverview(userId, now);
    expect(overview.eligible).toBe(true);
    expect(overview.copy.variant).toBe("december");
    expect(overview.copy.sub).toBe("2027 is almost here.");
    expect(await getCampaignState(userId)).not.toBeNull();
  });

  it("skips users outside their local campaign window", async () => {
    const userId = "push-outside";
    await createUser(userId);
    await addSubscription(userId);

    const result = await deliverDueNewYearPush(OUTSIDE);
    expect(result).toEqual({
      delivered: 0,
      skipped: 1,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
    expect(await getPushDelivery(userId)).toBeNull();
    expect(await getCampaignState(userId)).toBeNull();
  });

  it("releases the claim with backoff when all sends fail, allowing a later retry", async () => {
    const userId = "push-failure";
    await createUser(userId);
    await addSubscription(userId);
    mocks.sendNotification.mockRejectedValueOnce({ statusCode: 500, body: "boom" });

    expect(await deliverDueNewYearPush(IN_WINDOW)).toEqual({
      delivered: 0,
      skipped: 1,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    const failed = await getPushDelivery(userId);
    expect(failed?.delivered).toBe(false);
    expect(failed?.claimToken).toBeNull();
    expect(failed?.attemptCount).toBe(1);
    expect(failed?.nextAttemptAt?.toISOString()).toBe(
      new Date(IN_WINDOW.getTime() + newYearPushBackoffMs(1)).toISOString()
    );
    expect(failed?.lastFailure).toContain("500: boom");

    // Same instant is still in backoff, so no retry occurs yet.
    expect(await deliverDueNewYearPush(IN_WINDOW)).toEqual({
      delivered: 0,
      skipped: 1,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });

    mocks.sendNotification.mockResolvedValueOnce(undefined);
    expect(await deliverDueNewYearPush(failed!.nextAttemptAt!)).toEqual({
      delivered: 1,
      skipped: 0,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect((await getPushDelivery(userId))?.delivered).toBe(true);
  });

  it("delivers to UTC+14 before UTC-8 at the same instant", async () => {
    const plus14 = "push-plus14";
    const minus8 = "push-minus8";
    const plus14Endpoint = "https://push.example.test/send/ny-plus14";
    const minus8Endpoint = "https://push.example.test/send/ny-minus8";
    await createUser(plus14, "Pacific/Kiritimati");
    await createUser(minus8, "America/Los_Angeles");
    await addSubscription(plus14, plus14Endpoint);
    await addSubscription(minus8, minus8Endpoint);

    // UTC+14 is local 2027-01-01 02:00; UTC-8 is local 2026-12-31 04:00.
    const first = await deliverDueNewYearPush(new Date("2026-12-31T12:00:00.000Z"));
    expect(first).toEqual({
      delivered: 1,
      skipped: 1,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect(mocks.sendNotification.mock.calls[0]?.[0]).toMatchObject({ endpoint: plus14Endpoint });
    expect((await getPushDelivery(minus8))?.delivered ?? false).toBe(false);

    // 2027-01-01T08:00:00Z is local 2027-01-01 00:00 in Los Angeles.
    const second = await deliverDueNewYearPush(new Date("2027-01-01T08:00:00.000Z"));
    expect(second).toEqual({
      delivered: 1,
      skipped: 1,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);
    expect(mocks.sendNotification.mock.calls[1]?.[0]).toMatchObject({ endpoint: minus8Endpoint });
  });

  it("starts delivery exactly at local January 1 for a UTC user", async () => {
    const userId = "push-utc-boundary";
    await createUser(userId, "UTC");
    await addSubscription(userId);

    const before = await deliverNewYearPush(userId, new Date("2026-12-31T23:59:59.000Z"));
    expect(before).toEqual({ delivered: false, failure: "before_push_start" });

    const atMidnight = await deliverNewYearPush(userId, new Date("2027-01-01T00:00:00.000Z"));
    expect(atMidnight).toMatchObject({ delivered: true });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("respects fractional-offset timezones at local January 1", async () => {
    const kolkata = "push-kolkata";
    await createUser(kolkata, "Asia/Kolkata");
    await addSubscription(kolkata);

    // 18:29Z is 23:59 local Dec 31 (UTC+5:30).
    await expect(
      deliverNewYearPush(kolkata, new Date("2026-12-31T18:29:00.000Z"))
    ).resolves.toEqual({ delivered: false, failure: "before_push_start" });
    // 18:30Z is 00:00 local Jan 1.
    await expect(
      deliverNewYearPush(kolkata, new Date("2026-12-31T18:30:00.000Z"))
    ).resolves.toMatchObject({ delivered: true });

    const kathmandu = "push-kathmandu";
    await createUser(kathmandu, "Asia/Kathmandu");
    await addSubscription(kathmandu, "https://push.example.test/send/ny-kathmandu");

    // 18:14Z is 23:59 local Dec 31 (UTC+5:45).
    await expect(
      deliverNewYearPush(kathmandu, new Date("2026-12-31T18:14:00.000Z"))
    ).resolves.toEqual({ delivered: false, failure: "before_push_start" });
    // 18:15Z is 00:00 local Jan 1.
    await expect(
      deliverNewYearPush(kathmandu, new Date("2026-12-31T18:15:00.000Z"))
    ).resolves.toMatchObject({ delivered: true });
  });

  it("dispatches across the inclusive campaign window boundaries", async () => {
    const startUser = "push-window-start";
    const endUser = "push-window-end";
    const afterUser = "push-window-after";
    await createUser(startUser, "UTC");
    await createUser(endUser, "UTC");
    await createUser(afterUser, "UTC");
    await addSubscription(startUser, "https://push.example.test/send/ny-window-start");
    await addSubscription(endUser, "https://push.example.test/send/ny-window-end");
    await addSubscription(afterUser, "https://push.example.test/send/ny-window-after");

    await expect(
      deliverNewYearPush(startUser, new Date("2027-01-01T00:00:00.000Z"))
    ).resolves.toMatchObject({ delivered: true });
    await expect(
      deliverNewYearPush(endUser, new Date("2027-01-07T23:59:59.000Z"))
    ).resolves.toMatchObject({ delivered: true });

    const callsBefore = mocks.sendNotification.mock.calls.length;
    await expect(
      deliverNewYearPush(afterUser, new Date("2027-01-08T00:00:00.000Z"))
    ).resolves.toEqual({ delivered: false, failure: "outside_window" });
    expect(mocks.sendNotification.mock.calls.length).toBe(callsBefore);
  });

  it("cleans up invalid subscriptions and retries after backoff", async () => {
    const userId = "push-cleanup-retry";
    await createUser(userId);
    await addSubscription(userId);
    mocks.sendNotification.mockRejectedValueOnce({ statusCode: 410, body: "gone" });

    const failed = await deliverNewYearPush(userId, IN_WINDOW);
    expect(failed).toMatchObject({ delivered: false, failure: "error" });
    const failedDelivery = await getPushDelivery(userId);
    expect(failedDelivery?.delivered).toBe(false);
    expect(failedDelivery?.claimToken).toBeNull();
    expect(await subscriptionCount(userId)).toBe(0);

    await addSubscription(userId, "https://push.example.test/send/ny-fresh");
    expect(await deliverDueNewYearPush(failedDelivery!.nextAttemptAt!)).toEqual({
      delivered: 1,
      skipped: 0,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
  });

  it("returns no_subscription when the only subscription has invalid keys", async () => {
    const userId = "push-invalid-keys";
    await createUser(userId);
    await addSubscription(userId, SUBSCRIPTION.endpoint, { p256dh: "", auth: "" });

    const outcome = await deliverNewYearPush(userId, IN_WINDOW);
    expect(outcome).toEqual({ delivered: false, failure: "no_subscription" });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("prevents concurrent duplicate sends with an atomic claim", async () => {
    const userId = "push-concurrent";
    await createUser(userId);
    await addSubscription(userId);
    mocks.sendNotification.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(resolve, 50))
    );

    const outcomes = await Promise.all([
      deliverNewYearPush(userId, IN_WINDOW),
      deliverNewYearPush(userId, IN_WINDOW),
    ]);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    const delivered = outcomes.filter((outcome) => outcome.delivered);
    const unavailable = outcomes.filter((outcome) => outcome.failure === "claim_unavailable");
    expect(delivered).toHaveLength(1);
    expect(unavailable).toHaveLength(1);
    expect((await getPushDelivery(userId))?.delivered).toBe(true);
  });

  it("processes a bounded batch and paginates remaining candidates", async () => {
    for (const suffix of ["a", "b", "c"]) {
      const userId = `push-batch-${suffix}`;
      await createUser(userId);
      await addSubscription(userId, `https://push.example.test/send/ny-batch-${suffix}`);
    }

    const first = await deliverDueNewYearPush(IN_WINDOW, { batchSize: 2 });
    expect(first).toEqual({
      delivered: 2,
      skipped: 1,
      status: "ok",
      processed: 2,
      remaining: 1,
      hasMore: true,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);

    const second = await deliverDueNewYearPush(IN_WINDOW, { batchSize: 2 });
    expect(second).toEqual({
      delivered: 1,
      skipped: 2,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(3);
  });

  it("reclaims an expired lease after a crash immediately after claim", async () => {
    const userId = "push-crash-claim";
    await createUser(userId);
    await addSubscription(userId);
    const token = await claimPushDelivery(userId, IN_WINDOW);
    expect(token).toBeTypeOf("string");
    expect((await getPushDelivery(userId))?.attemptCount).toBe(1);

    const afterLease = new Date(IN_WINDOW.getTime() + NEW_YEAR_PUSH_LEASE_MS + 1);
    const result = await deliverDueNewYearPush(afterLease);
    expect(result).toEqual({
      delivered: 1,
      skipped: 0,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    const delivery = await getPushDelivery(userId);
    expect(delivery?.delivered).toBe(true);
    expect(delivery?.attemptCount).toBe(2);
    expect(delivery?.claimToken).toBeNull();
  });

  it("retries after provider acceptance when a crash skips finalization (duplicate accepted)", async () => {
    const userId = "push-crash-accept";
    await createUser(userId);
    await addSubscription(userId);
    const token = await claimPushDelivery(userId, IN_WINDOW);
    expect(token).toBeTypeOf("string");
    // Provider accepts the send, then the process crashes before finalize.
    const accepted = await sendToSubscription(
      userId,
      SUBSCRIPTION,
      JSON.stringify({}),
      { timeoutMs: 1_000 }
    );
    expect(accepted.ok).toBe(true);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);

    const afterLease = new Date(IN_WINDOW.getTime() + NEW_YEAR_PUSH_LEASE_MS + 1);
    const outcome = await deliverNewYearPush(userId, afterLease);
    expect(outcome).toMatchObject({ delivered: true });
    // At-least-once semantics: reclaim sends a duplicate because the earlier
    // provider acceptance was never finalized.
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);
    expect((await getPushDelivery(userId))?.delivered).toBe(true);
  });

  it("does not let invalid-key users starve valid users in the batch", async () => {
    await createUser("push-a-invalid");
    await addSubscription("push-a-invalid", "https://push.example.test/send/invalid", {
      p256dh: "",
      auth: "",
    });
    await createUser("push-z-valid");
    await addSubscription("push-z-valid", "https://push.example.test/send/valid");

    const result = await deliverDueNewYearPush(IN_WINDOW, { batchSize: 1 });
    expect(result).toEqual({
      delivered: 1,
      skipped: 1,
      status: "ok",
      processed: 1,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect(mocks.sendNotification.mock.calls[0]?.[0]).toMatchObject({
      endpoint: "https://push.example.test/send/valid",
    });
  });

  it("bounds retries with backoff and keeps persistently failing users out of the batch head", async () => {
    const failing = "push-a-fail";
    const fresh = "push-z-fresh";
    await createUser(failing);
    await addSubscription(failing, "https://push.example.test/send/fail");
    await createUser(fresh);
    await addSubscription(fresh, "https://push.example.test/send/fresh");
    mocks.sendNotification.mockImplementation(async (subscription: { endpoint: string }) => {
      if (subscription.endpoint.endsWith("/fail")) {
        throw { statusCode: 500, body: "boom" };
      }
      return undefined;
    });

    // First run (batchSize 1) picks the alphabetically-first failing user and backs it off.
    const first = await deliverDueNewYearPush(IN_WINDOW, { batchSize: 1 });
    expect(first).toEqual({
      delivered: 0,
      skipped: 2,
      status: "ok",
      processed: 1,
      remaining: 1,
      hasMore: true,
    });
    let failingDelivery = await getPushDelivery(failing);
    expect(failingDelivery?.attemptCount).toBe(1);
    expect(failingDelivery?.nextAttemptAt?.toISOString()).toBe(
      new Date(IN_WINDOW.getTime() + newYearPushBackoffMs(1)).toISOString()
    );

    // After backoff, fresh users (attemptCount 0) sort ahead of retries.
    const second = await deliverDueNewYearPush(failingDelivery!.nextAttemptAt!, {
      batchSize: 1,
    });
    expect(second).toEqual({
      delivered: 1,
      skipped: 1,
      status: "ok",
      processed: 1,
      remaining: 1,
      hasMore: true,
    });
    expect((await getPushDelivery(fresh))?.delivered).toBe(true);

    const expectedBackoffMinutes = [5, 10, 20, 40, 80];
    for (let attempt = 2; attempt <= NEW_YEAR_PUSH_MAX_ATTEMPTS; attempt += 1) {
      failingDelivery = await getPushDelivery(failing);
      const attemptAt = failingDelivery!.nextAttemptAt!;
      const outcome = await deliverNewYearPush(failing, attemptAt);
      expect(outcome).toMatchObject({ delivered: false, failure: "error" });
      failingDelivery = await getPushDelivery(failing);
      expect(failingDelivery?.attemptCount).toBe(attempt);
      expect(failingDelivery?.nextAttemptAt?.getTime()).toBe(
        attemptAt.getTime() + expectedBackoffMinutes[attempt - 1]! * 60_000
      );
    }

    // Exhausted attempts are excluded from the dispatcher and cannot claim again.
    const afterExhaustion = failingDelivery!.nextAttemptAt!;
    const third = await deliverDueNewYearPush(afterExhaustion, { batchSize: 1 });
    expect(third).toEqual({
      delivered: 0,
      skipped: 2,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });
    expect(await deliverNewYearPush(failing, afterExhaustion)).toMatchObject({
      delivered: false,
      failure: "claim_unavailable",
    });
    const failCalls = mocks.sendNotification.mock.calls.filter((call) =>
      String((call[0] as { endpoint: string }).endpoint).endsWith("/fail")
    );
    expect(failCalls).toHaveLength(NEW_YEAR_PUSH_MAX_ATTEMPTS);
  });

  it("finalizes when one of two devices succeeds and the other returns an error", async () => {
    const userId = "push-multi-partial";
    const good = "https://push.example.test/send/good";
    const bad = "https://push.example.test/send/bad";
    await createUser(userId);
    await addSubscription(userId, good);
    await addSubscription(userId, bad);
    mocks.sendNotification.mockImplementation(async (subscription: { endpoint: string }) => {
      if (subscription.endpoint === bad) throw { statusCode: 500, body: "boom" };
    });

    const outcome = await deliverNewYearPush(userId, IN_WINDOW);
    expect(outcome).toMatchObject({
      delivered: true,
      attempted: 2,
      succeeded: 1,
      endpoint: good,
    });
    const delivery = await getPushDelivery(userId);
    expect(delivery?.delivered).toBe(true);
    expect(delivery?.claimToken).toBeNull();
  });

  it("finalizes when one device throws unexpectedly after another succeeds", async () => {
    const userId = "push-multi-throw";
    const good = "https://push.example.test/send/good";
    const bad = "https://push.example.test/send/bad";
    await createUser(userId);
    await addSubscription(userId, good);
    await addSubscription(userId, bad);
    mocks.sendNotification.mockImplementation(async (subscription: { endpoint: string }) => {
      if (subscription.endpoint === bad) throw new Error("unexpected transport crash");
    });

    const outcome = await deliverNewYearPush(userId, IN_WINDOW);
    expect(outcome).toMatchObject({
      delivered: true,
      attempted: 2,
      succeeded: 1,
      endpoint: good,
    });
    expect((await getPushDelivery(userId))?.delivered).toBe(true);
  });

  it("still finalizes when expired-subscription cleanup throws after another device succeeds", async () => {
    const userId = "push-cleanup-throw";
    const good = "https://push.example.test/send/good";
    const gone = "https://push.example.test/send/gone";
    await createUser(userId);
    await addSubscription(userId, good);
    await addSubscription(userId, gone);
    await libsqlClient.execute(
      `CREATE TRIGGER fail_cleanup_delete BEFORE DELETE ON push_subscriptions WHEN OLD.endpoint = '${gone}' BEGIN SELECT RAISE(ABORT, 'cleanup failed'); END;`
    );
    try {
      mocks.sendNotification.mockImplementation(async (subscription: { endpoint: string }) => {
        if (subscription.endpoint === gone) throw { statusCode: 410, body: "gone" };
      });
      const outcome = await deliverNewYearPush(userId, IN_WINDOW);
      expect(outcome).toMatchObject({
        delivered: true,
        attempted: 2,
        succeeded: 1,
        endpoint: good,
      });
      expect(outcome.detail).toContain("cleanup failed");
      expect((await getPushDelivery(userId))?.delivered).toBe(true);
      expect(await subscriptionCount(userId)).toBe(2);
    } finally {
      await libsqlClient.execute("DROP TRIGGER IF EXISTS fail_cleanup_delete");
    }
  });

  it("times out a stalled send within the function budget and releases the claim", async () => {
    const userId = "push-timeout";
    await createUser(userId);
    await addSubscription(userId);
    mocks.sendNotification.mockImplementation(() => new Promise(() => {}));

    const startedAt = Date.now();
    const outcome = await deliverNewYearPush(userId, IN_WINDOW, { sendTimeoutMs: 25 });
    const elapsed = Date.now() - startedAt;
    expect(outcome).toMatchObject({
      delivered: false,
      failure: "error",
      attempted: 1,
      succeeded: 0,
    });
    expect(outcome.detail).toContain("timeout");
    expect(elapsed).toBeLessThan(1_000);
    expect(mocks.sendNotification.mock.calls[0]?.[2]).toMatchObject({ timeout: 25 });

    const delivery = await getPushDelivery(userId);
    expect(delivery?.delivered).toBe(false);
    expect(delivery?.claimToken).toBeNull();
    expect(delivery?.claimExpiresAt).toBeNull();
    expect(delivery?.nextAttemptAt).not.toBeNull();
  });

  it("stops starting users when remaining budget cannot cover one send timeout", async () => {
    const firstUser = "push-budget-a";
    const secondUser = "push-budget-b";
    await createUser(firstUser);
    await createUser(secondUser);
    await addSubscription(firstUser, "https://push.example.test/send/budget-a");
    await addSubscription(secondUser, "https://push.example.test/send/budget-b");
    mocks.sendNotification.mockImplementation(() => new Promise(() => {}));

    const result = await deliverDueNewYearPush(IN_WINDOW, {
      batchSize: 2,
      timeBudgetMs: 40,
      sendTimeoutMs: 25,
    });
    expect(result).toEqual({
      delivered: 0,
      skipped: 2,
      status: "ok",
      processed: 1,
      remaining: 1,
      hasMore: true,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect((await getPushDelivery(firstUser))?.claimToken).toBeNull();
    expect(await getPushDelivery(secondUser)).toBeNull();
  });

  it("skips invalid saved timezones without UTC fallback or rows", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const userId = "push-invalid-tz";
    await createUser(userId, "Not/AZone");
    await addSubscription(userId);

    const direct = await deliverNewYearPush(userId, IN_WINDOW);
    expect(direct).toEqual({ delivered: false, failure: "invalid_timezone" });
    expect(await getPushDelivery(userId)).toBeNull();
    expect(await getCampaignState(userId)).toBeNull();

    const dispatch = await deliverDueNewYearPush(IN_WINDOW);
    expect(dispatch).toEqual({
      delivered: 0,
      skipped: 1,
      status: "ok",
      processed: 0,
      remaining: 0,
      hasMore: false,
    });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
    expect(await getPushDelivery(userId)).toBeNull();
    expect(await getCampaignState(userId)).toBeNull();

    const logged = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain(userId);
    expect(logged).toContain("Not/AZone");
    expect(logged).not.toContain("@example.test");
  });

  it("does not create campaign state or firstImpressionAt from push-only delivery", async () => {
    const userId = "push-only-l1";
    await createUser(userId);
    await addSubscription(userId);

    expect((await deliverNewYearPush(userId, IN_WINDOW)).delivered).toBe(true);
    expect((await getPushDelivery(userId))?.delivered).toBe(true);
    expect(await getCampaignState(userId)).toBeNull();

    const overview = await getCampaignOverview(userId, IN_WINDOW);
    expect(overview.eligible).toBe(true);
    expect(overview.firstImpressionAt).toBe(IN_WINDOW.toISOString());
    expect(await getCampaignState(userId)).not.toBeNull();
  });

  it("prevents concurrent dispatcher runs from duplicating an active claim", async () => {
    const userId = "push-dispatcher-concurrent";
    await createUser(userId);
    await addSubscription(userId);
    mocks.sendNotification.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(resolve, 50))
    );

    const results = await Promise.all([
      deliverDueNewYearPush(IN_WINDOW),
      deliverDueNewYearPush(IN_WINDOW),
    ]);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect(results.reduce((sum, result) => sum + result.delivered, 0)).toBe(1);
    expect((await getPushDelivery(userId))?.delivered).toBe(true);
  });
});
