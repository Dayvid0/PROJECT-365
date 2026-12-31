import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-new-year-route-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir, state: { userId: null as string | null } };
});

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () =>
        fixture.state.userId
          ? { user: { id: fixture.state.userId }, session: { userId: fixture.state.userId } }
          : null,
    },
  },
}));

import { GET as getCampaignRoute } from "@/app/api/workspace/new-year-campaign/route";
import { POST as respondCampaignRoute } from "@/app/api/workspace/new-year-campaign/respond/route";
import {
  newYearCampaignCopy,
  type NewYearCampaignResponse,
} from "@/domain/new-year-campaign";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { getCampaignState } from "@/server/dal/new-year-repository";
import { db, libsqlClient, users } from "@/server/db";

const origin = "http://localhost";
const userA = "ny-route-a";
const userB = "ny-route-b";

async function createUser(id: string, timezone = "UTC") {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone })
    .onConflictDoNothing();
}

function getRequest(userId?: string) {
  return new Request(`${origin}/api/workspace/new-year-campaign`, {
    method: "GET",
    headers: userId ? { [WORKSPACE_SCOPE_HEADER]: userId } : undefined,
  });
}

function postRequest(body: unknown, userId?: string) {
  return new Request(`${origin}/api/workspace/new-year-campaign/respond`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(userId ? { [WORKSPACE_SCOPE_HEADER]: userId } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function readCampaign(response: Response) {
  expect(response.status).toBe(200);
  return (await response.json()) as NewYearCampaignResponse;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await Promise.all([createUser(userA), createUser(userB)]);
});

beforeEach(() => {
  fixture.state.userId = userA;
  vi.stubEnv("NEW_YEAR_2027_CAMPAIGN_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-01T12:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("new-year campaign API", () => {
  it("requires an authenticated session and matching workspace scope", async () => {
    fixture.state.userId = null;
    expect((await getCampaignRoute(getRequest())).status).toBe(401);

    fixture.state.userId = userA;
    expect((await getCampaignRoute(getRequest(userB))).status).toBe(403);
    expect((await respondCampaignRoute(postRequest({ choice: "primary" }, userB))).status).toBe(403);
  });

  it("returns the January copy and creates the state row on first read", async () => {
    const userId = "ny-route-jan1";
    await createUser(userId);
    fixture.state.userId = userId;

    const response = await getCampaignRoute(getRequest());
    const body = await readCampaign(response);
    expect(body.eligible).toBe(true);
    expect(body.acknowledged).toBe(false);
    expect(body.deferred).toBe(false);
    expect(body.copy).toEqual(newYearCampaignCopy("2027-01-01"));
    expect(body.copy.variant).toBe("january");
    expect(body.copy.sub).toBe("One life to make yours.");
    expect(body.firstImpressionAt).toBe("2027-01-01T12:00:00.000Z");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get(WORKSPACE_SCOPE_HEADER)).toBe(userId);
    expect(await getCampaignState(userId)).not.toBeNull();
  });

  it("returns the January copy variant on and after January 1", async () => {
    vi.setSystemTime(new Date("2027-01-02T12:00:00.000Z"));
    const userId = "ny-route-jan";
    await createUser(userId);
    fixture.state.userId = userId;

    const body = await readCampaign(await getCampaignRoute(getRequest()));
    expect(body.eligible).toBe(true);
    expect(body.copy.variant).toBe("january");
    expect(body.copy.sub).toBe("One life to make yours.");
    expect(body.copy.main).toContain("Welcome to 2027.");
  });

  it("starts in-app eligibility on the user's local December 31 with the approaching-year copy", async () => {
    const utcUser = "ny-route-utc-before";
    await createUser(utcUser, "UTC");
    fixture.state.userId = utcUser;
    vi.setSystemTime(new Date("2026-12-30T12:00:00.000Z"));
    const utcBefore = await readCampaign(await getCampaignRoute(getRequest()));
    expect(utcBefore.eligible).toBe(false);
    expect(await getCampaignState(utcUser)).toBeNull();

    vi.setSystemTime(new Date("2026-12-31T12:00:00.000Z"));
    const utcDec31 = await readCampaign(await getCampaignRoute(getRequest()));
    expect(utcDec31.eligible).toBe(true);
    expect(utcDec31.copy.variant).toBe("december");
    expect(utcDec31.copy.sub).toBe("2027 is almost here.");
    expect(utcDec31.copy.main).toContain("Tomorrow, a new year begins.");
    expect(utcDec31.copy.main).not.toContain("Welcome to 2027.");
    expect(utcDec31.firstImpressionAt).toBe("2026-12-31T12:00:00.000Z");
    expect(await getCampaignState(utcUser)).not.toBeNull();

    const laUser = "ny-route-la";
    await createUser(laUser, "America/Los_Angeles");
    fixture.state.userId = laUser;
    // 2027-01-01T02:00:00Z is local 2026-12-31 18:00 in Los Angeles.
    vi.setSystemTime(new Date("2027-01-01T02:00:00.000Z"));
    const laDec31 = await readCampaign(await getCampaignRoute(getRequest()));
    expect(laDec31.eligible).toBe(true);
    expect(laDec31.copy.variant).toBe("december");
    expect(laDec31.copy.sub).toBe("2027 is almost here.");

    // 2027-01-01T08:00:00Z is local 2027-01-01 00:00 in Los Angeles.
    vi.setSystemTime(new Date("2027-01-01T08:00:00.000Z"));
    const laEligible = await readCampaign(await getCampaignRoute(getRequest()));
    expect(laEligible.eligible).toBe(true);
    expect(laEligible.copy).toEqual(newYearCampaignCopy("2027-01-01"));
    expect(laEligible.copy.variant).toBe("january");
    expect(laEligible.copy.sub).toBe("One life to make yours.");
    expect(await getCampaignState(laUser)).not.toBeNull();
  });

  it("accepts a December 31 response", async () => {
    vi.setSystemTime(new Date("2026-12-31T12:00:00.000Z"));
    const userId = "ny-route-respond-dec31";
    await createUser(userId);
    fixture.state.userId = userId;

    const deferred = await readCampaign(
      await respondCampaignRoute(postRequest({ choice: "later" }))
    );
    expect(deferred.deferred).toBe(true);
    expect(deferred.acknowledged).toBe(false);

    const acknowledged = await readCampaign(
      await respondCampaignRoute(postRequest({ choice: "primary" }))
    );
    expect(acknowledged.acknowledged).toBe(true);
    expect(acknowledged.deferred).toBe(false);
  });

  it("acknowledges on primary and defers on later, idempotently", async () => {
    const userId = "ny-route-respond";
    await createUser(userId);
    fixture.state.userId = userId;

    const deferred = await readCampaign(
      await respondCampaignRoute(postRequest({ choice: "later" }))
    );
    expect(deferred.deferred).toBe(true);
    expect(deferred.acknowledged).toBe(false);

    const acknowledged = await readCampaign(
      await respondCampaignRoute(postRequest({ choice: "primary" }))
    );
    expect(acknowledged.acknowledged).toBe(true);
    expect(acknowledged.deferred).toBe(false);

    const repeated = await readCampaign(
      await respondCampaignRoute(postRequest({ choice: "primary" }))
    );
    expect(repeated.acknowledged).toBe(true);
  });

  it("rejects an invalid response choice", async () => {
    fixture.state.userId = userA;
    const response = await respondCampaignRoute(postRequest({ choice: "maybe" }));
    expect(response.status).toBe(400);
  });

  it("returns no eligibility when the flag is disabled and writes no state", async () => {
    vi.stubEnv("NEW_YEAR_2027_CAMPAIGN_ENABLED", "false");
    const userId = "ny-route-flag-off";
    await createUser(userId);
    fixture.state.userId = userId;

    const body = await readCampaign(await getCampaignRoute(getRequest()));
    expect(body.eligible).toBe(false);
    expect(await getCampaignState(userId)).toBeNull();

    const responded = await readCampaign(
      await respondCampaignRoute(postRequest({ choice: "primary" }))
    );
    expect(responded.eligible).toBe(false);
    expect(responded.acknowledged).toBe(false);
    expect(await getCampaignState(userId)).toBeNull();
  });
});
