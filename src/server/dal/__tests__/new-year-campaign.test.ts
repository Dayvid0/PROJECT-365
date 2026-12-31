import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-new-year-campaign-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import {
  campaignCopyVariant,
  isValidTimezone,
  isNewYearCampaignEnabled,
  isNewYearPushDateEligible,
  isWithinNewYearCampaignWindow,
  NEW_YEAR_CAMPAIGN_BANNER_COPY,
  NEW_YEAR_CAMPAIGN_DECEMBER_MAIN,
  NEW_YEAR_CAMPAIGN_DECEMBER_SUB,
  NEW_YEAR_CAMPAIGN_HEADING,
  NEW_YEAR_CAMPAIGN_ID,
  NEW_YEAR_CAMPAIGN_JANUARY_MAIN,
  NEW_YEAR_CAMPAIGN_JANUARY_SUB,
  NEW_YEAR_PUSH_LEASE_MS,
  NEW_YEAR_PUSH_MAX_ATTEMPTS,
  newYearCampaignCopy,
  newYearPushBackoffMs,
} from "@/domain/new-year-campaign";
import { localDateForInstant } from "@/domain/schedule";
import {
  acknowledgeCampaign,
  claimPushDelivery,
  deferCampaign,
  ensureCampaignState,
  finalizePushDelivery,
  getCampaignOverview,
  getCampaignState,
  getPushDelivery,
  isCampaignActive,
  markPushDelivered,
  markShown,
  releasePushDelivery,
  respondToCampaign,
} from "@/server/dal/new-year-repository";
import {
  db,
  libsqlClient,
  newYearCampaignStates,
  newYearPushDeliveries,
  users,
} from "@/server/db";

async function createUser(id: string, timezone = "UTC") {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone })
    .onConflictDoNothing();
}

async function stateCount(userId: string) {
  const rows = await db
    .select()
    .from(newYearCampaignStates)
    .where(eq(newYearCampaignStates.userId, userId));
  return rows.length;
}

const INSIDE = new Date("2027-01-01T12:00:00.000Z");
const JAN_1 = new Date("2027-01-01T12:00:00.000Z");
const JAN_2 = new Date("2027-01-02T12:00:00.000Z");
const JAN_3 = new Date("2027-01-03T12:00:00.000Z");
const DEC_31 = new Date("2026-12-31T12:00:00.000Z");
const BEFORE = new Date("2026-12-30T12:00:00.000Z");
const AFTER = new Date("2027-01-08T12:00:00.000Z");

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});

beforeEach(() => {
  vi.stubEnv("NEW_YEAR_2027_CAMPAIGN_ENABLED", "true");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("new-year campaign domain helpers", () => {
  it("uses an inclusive Dec 31 2026 – Jan 7 2027 window with date-sensitive copy", () => {
    expect(isNewYearCampaignWindow("2026-12-31")).toBe(true);
    expect(isNewYearCampaignWindow("2027-01-01")).toBe(true);
    expect(isNewYearCampaignWindow("2027-01-07")).toBe(true);
    expect(isNewYearCampaignWindow("2026-12-30")).toBe(false);
    expect(isNewYearCampaignWindow("2027-01-08")).toBe(false);
    expect(campaignCopyVariant("2026-12-31")).toBe("december");
    expect(campaignCopyVariant("2027-01-01")).toBe("january");
    expect(campaignCopyVariant("2027-01-07")).toBe("january");

    const december = newYearCampaignCopy("2026-12-31");
    expect(december).toEqual({
      heading: NEW_YEAR_CAMPAIGN_HEADING,
      sub: "2027 is almost here.",
      main: NEW_YEAR_CAMPAIGN_DECEMBER_MAIN,
      variant: "december",
    });
    expect(december.heading).toBe("365 NEW OPPORTUNITIES.");
    expect(december.sub).toBe(NEW_YEAR_CAMPAIGN_DECEMBER_SUB);
    expect(december.main).toContain("Tomorrow, a new year begins.");
    expect(december.main).toContain("ETHOS — Own your days.");
    expect(december.main).not.toContain("Welcome to 2027.");

    const january = newYearCampaignCopy("2027-01-01");
    expect(january).toEqual({
      heading: NEW_YEAR_CAMPAIGN_HEADING,
      sub: "One life to make yours.",
      main: NEW_YEAR_CAMPAIGN_JANUARY_MAIN,
      variant: "january",
    });
    expect(january.heading).toBe("365 NEW OPPORTUNITIES.");
    expect(january.sub).toBe(NEW_YEAR_CAMPAIGN_JANUARY_SUB);
    expect(january.main).toContain("Welcome to 2027.");
    expect(january.main).toContain("ETHOS — Own your days.");
    expect(newYearCampaignCopy("2027-01-07")).toEqual(january);
    expect(NEW_YEAR_CAMPAIGN_BANNER_COPY).toBe(
      "365 days. Your direction. Your journey. Make today count."
    );
  });

  it("gates push eligibility on the campaign window and January 1 push start", () => {
    expect(isNewYearPushDateEligible("2026-12-31")).toBe(false);
    expect(isWithinNewYearCampaignWindow("2026-12-31")).toBe(true);
    expect(isNewYearPushDateEligible("2027-01-01")).toBe(true);
    expect(isNewYearPushDateEligible("2027-01-07")).toBe(true);
    expect(isNewYearPushDateEligible("2027-01-08")).toBe(false);
  });

  it("only enables the campaign flag when explicitly true", () => {
    expect(isNewYearCampaignEnabled({ NEW_YEAR_2027_CAMPAIGN_ENABLED: "true" })).toBe(true);
    expect(isNewYearCampaignEnabled({ NEW_YEAR_2027_CAMPAIGN_ENABLED: "false" })).toBe(false);
    expect(isNewYearCampaignEnabled({})).toBe(false);
  });
});

function isNewYearCampaignWindow(date: string) {
  return isWithinNewYearCampaignWindow(date);
}

describe("new-year campaign repository", () => {
  it("makes an existing user eligible inside the window and creates the state row lazily", async () => {
    const userId = "ny-existing";
    await createUser(userId);
    expect(await getCampaignState(userId)).toBeNull();

    const overview = await getCampaignOverview(userId, INSIDE);
    expect(overview.eligible).toBe(true);
    expect(overview.acknowledged).toBe(false);
    expect(overview.deferred).toBe(false);
    expect(overview.copy.variant).toBe("january");
    expect(overview.copy.sub).toBe("One life to make yours.");
    expect(overview.firstImpressionAt).toBe(INSIDE.toISOString());

    const state = await getCampaignState(userId);
    expect(state).not.toBeNull();
    expect(state?.acknowledged).toBe(false);
    expect(state?.deferred).toBe(false);
    expect(state?.lastShownAt?.toISOString()).toBe(INSIDE.toISOString());
    expect(await stateCount(userId)).toBe(1);
  });

  it("makes a brand-new user eligible inside the window", async () => {
    const userId = "ny-new-user";
    await createUser(userId);
    const overview = await getCampaignOverview(userId, JAN_1);
    expect(overview.eligible).toBe(true);
    expect(overview.copy.variant).toBe("january");
    expect(overview.copy.sub).toBe("One life to make yours.");
    expect(overview.copy.main).toContain("Welcome to 2027.");
    expect(await stateCount(userId)).toBe(1);
  });

  it("makes a December 31 user in-app eligible with the approaching-year copy", async () => {
    const userId = "ny-dec-31";
    await createUser(userId, "UTC");
    expect(await getCampaignState(userId)).toBeNull();

    const overview = await getCampaignOverview(userId, DEC_31);
    expect(overview.eligible).toBe(true);
    expect(overview.copy.variant).toBe("december");
    expect(overview.copy.sub).toBe("2027 is almost here.");
    expect(overview.copy.main).toContain("Tomorrow, a new year begins.");
    expect(overview.copy.main).not.toContain("Welcome to 2027.");
    expect(overview.firstImpressionAt).toBe(DEC_31.toISOString());
    expect(await stateCount(userId)).toBe(1);
  });

  it("is not eligible before or after the window and creates no state row", async () => {
    const userId = "ny-outside";
    await createUser(userId);

    const before = await getCampaignOverview(userId, BEFORE);
    expect(before.eligible).toBe(false);
    expect(before.acknowledged).toBe(false);
    expect(before.deferred).toBe(false);
    expect(before.firstImpressionAt).toBeNull();
    expect(await getCampaignState(userId)).toBeNull();

    const after = await getCampaignOverview(userId, AFTER);
    expect(after.eligible).toBe(false);
    expect(after.copy.variant).toBe("january");
    expect(await getCampaignState(userId)).toBeNull();
    expect(await isCampaignActive(userId, BEFORE)).toBe(false);
    expect(await isCampaignActive(userId, AFTER)).toBe(false);
    expect(await isCampaignActive(userId, DEC_31)).toBe(true);
  });

  it("evaluates the window on the user's saved timezone local date", async () => {
    const userId = "ny-la-user";
    await createUser(userId, "America/Los_Angeles");
    // 07:00 UTC on Jan 1 is still Dec 31 23:00 in Los Angeles (December copy).
    const localDec31 = new Date("2027-01-01T07:00:00.000Z");
    expect(await isCampaignActive(userId, localDec31)).toBe(true);
    const decemberOverview = await getCampaignOverview(userId, localDec31);
    expect(decemberOverview.eligible).toBe(true);
    expect(decemberOverview.copy.variant).toBe("december");
    expect(decemberOverview.copy.sub).toBe("2027 is almost here.");
    // 08:00 UTC on Jan 1 is Jan 1 00:00 in Los Angeles (January copy).
    const localJan1 = new Date("2027-01-01T08:00:00.000Z");
    expect(await isCampaignActive(userId, localJan1)).toBe(true);
    const januaryOverview = await getCampaignOverview(userId, localJan1);
    expect(januaryOverview.eligible).toBe(true);
    expect(januaryOverview.copy.variant).toBe("january");
    expect(januaryOverview.copy.sub).toBe("One life to make yours.");
    // 07:00 UTC on Jan 8 is still Jan 7 23:00 in Los Angeles (last inclusive day).
    expect(await isCampaignActive(userId, new Date("2027-01-08T07:00:00.000Z"))).toBe(true);
    // 08:00 UTC on Jan 8 is Jan 8 00:00 in Los Angeles (expired).
    expect(await isCampaignActive(userId, new Date("2027-01-08T08:00:00.000Z"))).toBe(false);
  });

  it("transitions from December 31 copy to January copy at local midnight across timezones", async () => {
    const kiritimati = "ny-transition-kiritimati";
    const losAngeles = "ny-transition-la";
    await createUser(kiritimati, "Pacific/Kiritimati");
    await createUser(losAngeles, "America/Los_Angeles");

    // 2026-12-31T10:00:00Z: Kiritimati (UTC+14) is local 2027-01-01 00:00;
    // Los Angeles (UTC-8) is local 2026-12-31 02:00.
    const instant = new Date("2026-12-31T10:00:00.000Z");
    const kiritimatiOverview = await getCampaignOverview(kiritimati, instant);
    expect(kiritimatiOverview.eligible).toBe(true);
    expect(kiritimatiOverview.copy.variant).toBe("january");
    expect(kiritimatiOverview.copy.sub).toBe("One life to make yours.");
    expect(kiritimatiOverview.copy.main).toContain("Welcome to 2027.");

    const laOverview = await getCampaignOverview(losAngeles, instant);
    expect(laOverview.eligible).toBe(true);
    expect(laOverview.copy.variant).toBe("december");
    expect(laOverview.copy.sub).toBe("2027 is almost here.");
    expect(laOverview.copy.main).toContain("Tomorrow, a new year begins.");
    expect(laOverview.copy.main).not.toContain("Welcome to 2027.");

    const utcUser = "ny-transition-utc";
    await createUser(utcUser, "UTC");
    const beforeMidnight = await getCampaignOverview(
      utcUser,
      new Date("2026-12-31T23:59:59.000Z")
    );
    expect(beforeMidnight.copy.variant).toBe("december");
    expect(beforeMidnight.copy.sub).toBe("2027 is almost here.");
    const atMidnight = await getCampaignOverview(utcUser, new Date("2027-01-01T00:00:00.000Z"));
    expect(atMidnight.copy.variant).toBe("january");
    expect(atMidnight.copy.sub).toBe("One life to make yours.");
  });

  it("defers on December 31, reopens on local January 1, and acknowledgement stays permanent", async () => {
    const deferredUser = "ny-dec-defer";
    await createUser(deferredUser, "UTC");
    const deferred = await respondToCampaign(deferredUser, "later", DEC_31);
    expect(deferred.deferred).toBe(true);
    expect(deferred.acknowledged).toBe(false);

    const sameDay = await getCampaignOverview(deferredUser, new Date("2026-12-31T20:00:00.000Z"));
    expect(sameDay.deferred).toBe(true);

    const nextDay = await getCampaignOverview(deferredUser, new Date("2027-01-01T00:00:00.000Z"));
    expect(nextDay.eligible).toBe(true);
    expect(nextDay.deferred).toBe(false);
    expect(nextDay.acknowledged).toBe(false);
    expect(nextDay.copy.variant).toBe("january");
    expect(await stateCount(deferredUser)).toBe(1);

    const ackUser = "ny-dec-ack";
    await createUser(ackUser, "UTC");
    const acknowledged = await respondToCampaign(ackUser, "primary", DEC_31);
    expect(acknowledged.acknowledged).toBe(true);
    expect(acknowledged.deferred).toBe(false);

    for (const instant of [JAN_1, JAN_2, new Date("2027-01-07T12:00:00.000Z")]) {
      const overview = await getCampaignOverview(ackUser, instant);
      expect(overview.acknowledged).toBe(true);
      expect(overview.deferred).toBe(false);
    }
    const expired = await getCampaignOverview(ackUser, AFTER);
    expect(expired.eligible).toBe(false);
    expect(expired.acknowledged).toBe(true);
    expect(await stateCount(ackUser)).toBe(1);
  });

  it("returns no eligibility when the feature flag is off, even inside the window", async () => {
    vi.stubEnv("NEW_YEAR_2027_CAMPAIGN_ENABLED", "false");
    const userId = "ny-flag-off";
    await createUser(userId);

    const overview = await getCampaignOverview(userId, INSIDE);
    expect(overview.eligible).toBe(false);
    expect(overview.acknowledged).toBe(false);
    expect(overview.deferred).toBe(false);
    expect(await getCampaignState(userId)).toBeNull();

    const responded = await respondToCampaign(userId, "primary", INSIDE);
    expect(responded.eligible).toBe(false);
    expect(responded.acknowledged).toBe(false);
    expect(await getCampaignState(userId)).toBeNull();
  });

  it("acknowledges on primary, clears deferral, and stays idempotent", async () => {
    const userId = "ny-ack";
    await createUser(userId);
    await respondToCampaign(userId, "later", INSIDE);
    const acknowledged = await respondToCampaign(userId, "primary", INSIDE);
    expect(acknowledged.acknowledged).toBe(true);
    expect(acknowledged.deferred).toBe(false);
    expect(acknowledged.eligible).toBe(true);

    const again = await respondToCampaign(userId, "primary", JAN_1);
    expect(again.acknowledged).toBe(true);
    expect(again.deferred).toBe(false);
    expect(await stateCount(userId)).toBe(1);
    const state = await getCampaignState(userId);
    expect(state?.deferredAt).toBeNull();
  });

  it("defers on later, hides the modal for that local day, and reopens on a later day in the window", async () => {
    const userId = "ny-defer";
    await createUser(userId);

    const deferred = await respondToCampaign(userId, "later", INSIDE);
    expect(deferred.deferred).toBe(true);
    expect(deferred.acknowledged).toBe(false);
    expect(deferred.eligible).toBe(true);
    const state = await getCampaignState(userId);
    expect(state?.deferredAt?.toISOString()).toBe(INSIDE.toISOString());

    const sameDay = await getCampaignOverview(userId, new Date("2027-01-01T20:00:00.000Z"));
    expect(sameDay.deferred).toBe(true);
    expect(sameDay.acknowledged).toBe(false);

    const nextDay = await getCampaignOverview(userId, JAN_2);
    expect(nextDay.eligible).toBe(true);
    expect(nextDay.deferred).toBe(false);
    expect(nextDay.acknowledged).toBe(false);
    expect(await stateCount(userId)).toBe(1);

    // Re-deferring on the new day still hides it for that day.
    const deferredAgain = await respondToCampaign(userId, "later", JAN_2);
    expect(deferredAgain.deferred).toBe(true);
    const stillSameDay = await getCampaignOverview(userId, new Date("2027-01-02T23:00:00.000Z"));
    expect(stillSameDay.deferred).toBe(true);
    const followingDay = await getCampaignOverview(userId, JAN_3);
    expect(followingDay.deferred).toBe(false);
  });

  it("keeps state writes user-scoped and idempotent", async () => {
    const userA = "ny-scope-a";
    const userB = "ny-scope-b";
    await Promise.all([createUser(userA), createUser(userB)]);

    const first = await ensureCampaignState(userA, INSIDE);
    const second = await ensureCampaignState(userA, JAN_1);
    expect(second.id).toBe(first.id);
    expect(second.firstImpressionAt.toISOString()).toBe(INSIDE.toISOString());
    expect(await stateCount(userA)).toBe(1);

    await acknowledgeCampaign(userA, INSIDE);
    expect((await getCampaignState(userB))).toBeNull();
    expect((await getCampaignOverview(userB, INSIDE)).acknowledged).toBe(false);

    await markShown(userA, JAN_1);
    const shown = await markShown(userA, JAN_2);
    expect(shown.lastShownAt?.toISOString()).toBe(JAN_2.toISOString());

    const pushed = await markPushDelivered(userA, JAN_1);
    expect(pushed.delivered).toBe(true);
    expect(pushed.deliveredAt?.toISOString()).toBe(JAN_1.toISOString());
    const pushedAgain = await markPushDelivered(userA, JAN_2);
    expect(pushedAgain.delivered).toBe(true);
    expect(pushedAgain.deliveredAt?.toISOString()).toBe(JAN_2.toISOString());
  });

  it("uses recoverable leases and rejects stale claim owners", async () => {
    const userId = "ny-push-claim";
    await createUser(userId);

    const firstToken = await claimPushDelivery(userId, INSIDE);
    expect(firstToken).toBeTypeOf("string");
    // Active claim blocks a second claim at the same instant.
    expect(await claimPushDelivery(userId, INSIDE)).toBeNull();
    const claimed = await getPushDelivery(userId);
    expect(claimed?.delivered).toBe(false);
    expect(claimed?.claimToken).toBe(firstToken);
    expect(claimed?.attemptCount).toBe(1);
    expect(claimed?.claimExpiresAt?.toISOString()).toBe(
      new Date(INSIDE.getTime() + NEW_YEAR_PUSH_LEASE_MS).toISOString()
    );

    // Expired claim is reclaimable; the old owner can no longer finalize/release.
    const afterLease = new Date(INSIDE.getTime() + NEW_YEAR_PUSH_LEASE_MS + 1);
    const secondToken = await claimPushDelivery(userId, afterLease);
    expect(secondToken).toBeTypeOf("string");
    expect(secondToken).not.toBe(firstToken);
    expect(await finalizePushDelivery(userId, firstToken!, afterLease)).toBe(false);
    expect(await releasePushDelivery(userId, firstToken!, afterLease)).toBe(false);
    const stillClaimed = await getPushDelivery(userId);
    expect(stillClaimed?.delivered).toBe(false);
    expect(stillClaimed?.claimToken).toBe(secondToken);
    expect(stillClaimed?.attemptCount).toBe(2);

    // Zero successes release the current claim with backoff and no claim fields.
    expect(
      await releasePushDelivery(userId, secondToken!, afterLease, undefined, "500: boom")
    ).toBe(true);
    const released = await getPushDelivery(userId);
    expect(released?.delivered).toBe(false);
    expect(released?.claimToken).toBeNull();
    expect(released?.claimedAt).toBeNull();
    expect(released?.claimExpiresAt).toBeNull();
    expect(released?.nextAttemptAt?.toISOString()).toBe(
      new Date(afterLease.getTime() + newYearPushBackoffMs(2)).toISOString()
    );
    expect(released?.lastFailure).toBe("500: boom");

    // Backoff prevents an immediate reclaim; a due time can claim and finalize.
    expect(await claimPushDelivery(userId, afterLease)).toBeNull();
    const due = released!.nextAttemptAt!;
    const thirdToken = await claimPushDelivery(userId, due);
    expect(thirdToken).toBeTypeOf("string");
    expect(await finalizePushDelivery(userId, thirdToken!, due)).toBe(true);
    const delivered = await getPushDelivery(userId);
    expect(delivered?.delivered).toBe(true);
    expect(delivered?.deliveredAt?.toISOString()).toBe(due.toISOString());
    expect(delivered?.claimToken).toBeNull();
  });

  it("never resets a completed delivery or creates campaign state from push", async () => {
    const userId = "ny-push-complete";
    await createUser(userId);
    const token = await claimPushDelivery(userId, INSIDE);
    expect(await finalizePushDelivery(userId, token!, INSIDE)).toBe(true);

    const afterLease = new Date(INSIDE.getTime() + NEW_YEAR_PUSH_LEASE_MS + 1);
    expect(await claimPushDelivery(userId, afterLease)).toBeNull();
    expect(await releasePushDelivery(userId, token!, afterLease)).toBe(false);
    expect(await finalizePushDelivery(userId, token!, afterLease)).toBe(false);
    const delivery = await getPushDelivery(userId);
    expect(delivery?.delivered).toBe(true);
    expect(delivery?.deliveredAt?.toISOString()).toBe(INSIDE.toISOString());
    // Push-only delivery must not create an in-app campaign state row.
    expect(await getCampaignState(userId)).toBeNull();
    expect(await stateCount(userId)).toBe(0);
  });

  it("bounds retry attempts and computes exponential backoff", () => {
    expect(newYearPushBackoffMs(1)).toBe(5 * 60_000);
    expect(newYearPushBackoffMs(2)).toBe(10 * 60_000);
    expect(newYearPushBackoffMs(3)).toBe(20 * 60_000);
    expect(newYearPushBackoffMs(4)).toBe(40 * 60_000);
    expect(newYearPushBackoffMs(5)).toBe(80 * 60_000);
    expect(newYearPushBackoffMs(10)).toBe(6 * 60 * 60_000);
    expect(NEW_YEAR_PUSH_MAX_ATTEMPTS).toBe(5);
    expect(isValidTimezone("Australia/Sydney")).toBe(true);
    expect(isValidTimezone("UTC")).toBe(true);
    expect(isValidTimezone("Not/AZone")).toBe(false);
    expect(isValidTimezone("")).toBe(false);
    expect(isValidTimezone(null)).toBe(false);
  });

  it("exhausts claims after the maximum attempts", async () => {
    const userId = "ny-push-exhaust";
    await createUser(userId);
    let now = INSIDE;
    for (let attempt = 1; attempt <= NEW_YEAR_PUSH_MAX_ATTEMPTS; attempt += 1) {
      const token = await claimPushDelivery(userId, now);
      expect(token).toBeTypeOf("string");
      expect(await releasePushDelivery(userId, token!, now)).toBe(true);
      now = (await getPushDelivery(userId))!.nextAttemptAt!;
    }
    expect((await getPushDelivery(userId))?.attemptCount).toBe(NEW_YEAR_PUSH_MAX_ATTEMPTS);
    expect(await claimPushDelivery(userId, now)).toBeNull();
  });

  it("does not display the campaign after acknowledgement or expiry", async () => {
    const userId = "ny-after-ack";
    await createUser(userId);
    await acknowledgeCampaign(userId, INSIDE);

    const acknowledged = await getCampaignOverview(userId, JAN_1);
    expect(acknowledged.eligible).toBe(true);
    expect(acknowledged.acknowledged).toBe(true);
    expect(acknowledged.deferred).toBe(false);

    const expired = await getCampaignOverview(userId, AFTER);
    expect(expired.eligible).toBe(false);
    expect(expired.acknowledged).toBe(true);

    // Deferral state is retained for the banner on the same day but expires with the window.
    const deferredUser = "ny-after-expiry";
    await createUser(deferredUser);
    await deferCampaign(deferredUser, INSIDE);
    const expiredDeferred = await getCampaignOverview(deferredUser, AFTER);
    expect(expiredDeferred.eligible).toBe(false);
    expect(expiredDeferred.deferred).toBe(true);
  });

  it("treats invalid saved timezones as ineligible without UTC fallback", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const userId = "ny-invalid-tz";
    await createUser(userId, "Not/AZone");

    const overview = await getCampaignOverview(userId, INSIDE);
    expect(overview.eligible).toBe(false);
    expect(overview.firstImpressionAt).toBeNull();
    expect(await getCampaignState(userId)).toBeNull();
    expect(await isCampaignActive(userId, INSIDE)).toBe(false);

    const responded = await respondToCampaign(userId, "primary", INSIDE);
    expect(responded.eligible).toBe(false);
    expect(responded.acknowledged).toBe(false);
    expect(await getCampaignState(userId)).toBeNull();
    expect(await stateCount(userId)).toBe(0);

    const logged = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain(userId);
    expect(logged).toContain("Not/AZone");
    expect(logged).not.toContain("@example.test");
    warn.mockRestore();
  });

  it("keeps DST offsets and transitions correct for campaign eligibility", async () => {
    const sydney = "ny-dst-sydney";
    await createUser(sydney, "Australia/Sydney");
    // Sydney is UTC+11 in January (DST): 13:00Z is local Jan 1 00:00.
    expect(localDateForInstant(new Date("2026-12-31T12:59:59.000Z"), "Australia/Sydney")).toBe(
      "2026-12-31"
    );
    expect(localDateForInstant(new Date("2026-12-31T13:00:00.000Z"), "Australia/Sydney")).toBe(
      "2027-01-01"
    );
    expect(await isCampaignActive(sydney, new Date("2026-12-31T12:59:59.000Z"))).toBe(true);
    expect(await isCampaignActive(sydney, new Date("2026-12-31T13:00:00.000Z"))).toBe(true);
    expect(
      newYearCampaignCopy(
        localDateForInstant(new Date("2026-12-31T12:59:59.000Z"), "Australia/Sydney")
      ).variant
    ).toBe("december");
    expect(
      newYearCampaignCopy(
        localDateForInstant(new Date("2026-12-31T13:00:00.000Z"), "Australia/Sydney")
      ).variant
    ).toBe("january");

    // America/New_York DST transitions (2027-03-14 spring forward, 2027-11-07 fall back).
    expect(localDateForInstant(new Date("2027-03-14T04:59:59.000Z"), "America/New_York")).toBe(
      "2027-03-13"
    );
    expect(localDateForInstant(new Date("2027-03-14T05:00:00.000Z"), "America/New_York")).toBe(
      "2027-03-14"
    );
    expect(localDateForInstant(new Date("2027-03-14T07:00:00.000Z"), "America/New_York")).toBe(
      "2027-03-14"
    );
    expect(localDateForInstant(new Date("2027-11-07T04:59:59.000Z"), "America/New_York")).toBe(
      "2027-11-07"
    );
    expect(localDateForInstant(new Date("2027-11-07T06:00:00.000Z"), "America/New_York")).toBe(
      "2027-11-07"
    );
  });

  it("preserves completed deliveries when migrating 0041 to 0042", async () => {
    const migrationPath = join(fixture.dir, "migration-0042.db");
    const client = createClient({ url: `file:${migrationPath}` });
    const migrationDb = drizzle(client);
    try {
      const journal = JSON.parse(
        readFileSync("drizzle/meta/_journal.json", "utf8")
      ) as { entries: Array<{ tag: string }> };
      const index = journal.entries.findIndex(
        (entry) => entry.tag === "0042_new_year_push_deliveries"
      );
      expect(index).toBeGreaterThan(0);
      const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });
      for (const migration of migrations.slice(0, index)) {
        for (const statement of migration.sql) {
          if (statement.trim()) await client.execute(statement);
        }
      }

      const deliveredAt = new Date("2027-01-01T10:00:00.000Z");
      const updatedAt = new Date("2027-01-01T11:00:00.000Z");
      await migrationDb.insert(users).values({
        id: "legacy-delivered",
        name: "legacy",
        email: "legacy@example.test",
        timezone: "UTC",
      });
      await migrationDb.insert(users).values({
        id: "legacy-undelivered",
        name: "legacy2",
        email: "legacy2@example.test",
        timezone: "UTC",
      });
      await migrationDb.insert(newYearCampaignStates).values([
        {
          userId: "legacy-delivered",
          campaignId: NEW_YEAR_CAMPAIGN_ID,
          firstImpressionAt: deliveredAt,
          pushDelivered: true,
          pushDeliveredAt: deliveredAt,
          createdAt: deliveredAt,
          updatedAt,
        },
        {
          userId: "legacy-undelivered",
          campaignId: NEW_YEAR_CAMPAIGN_ID,
          firstImpressionAt: deliveredAt,
          pushDelivered: false,
          createdAt: deliveredAt,
          updatedAt,
        },
      ]);

      const migration42 = migrations[index]!;
      for (const statement of migration42.sql) {
        if (statement.trim()) await client.execute(statement);
      }

      const deliveries = await migrationDb.select().from(newYearPushDeliveries);
      expect(deliveries).toHaveLength(1);
      expect(deliveries[0]).toMatchObject({
        userId: "legacy-delivered",
        campaignId: NEW_YEAR_CAMPAIGN_ID,
        delivered: true,
        attemptCount: 1,
        claimToken: null,
        claimedAt: null,
        claimExpiresAt: null,
        nextAttemptAt: null,
        lastFailure: null,
      });
      expect(deliveries[0]?.deliveredAt?.toISOString()).toBe(deliveredAt.toISOString());

      const legacy = await migrationDb
        .select()
        .from(newYearCampaignStates)
        .where(eq(newYearCampaignStates.userId, "legacy-delivered"));
      expect(legacy).toHaveLength(1);
      expect(legacy[0]?.pushDelivered).toBe(true);
      expect(legacy[0]?.pushDeliveredAt?.toISOString()).toBe(deliveredAt.toISOString());
      expect(legacy[0]?.firstImpressionAt.toISOString()).toBe(deliveredAt.toISOString());
    } finally {
      client.close();
    }
  });
});
