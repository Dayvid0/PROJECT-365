import { readFileSync, rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-vault-route-"));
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

import { GET as getVaultRoute } from "@/app/api/workspace/vault/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import type { VaultResponse } from "@/domain/vault";
import { db, libsqlClient, rewardsCatalogue, users } from "@/server/db";

const origin = "http://localhost";

async function createUser(id: string) {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone: "UTC" })
    .onConflictDoNothing();
}

function request(query = "", userId?: string) {
  return new Request(`${origin}/api/workspace/vault${query}`, {
    method: "GET",
    headers: userId ? { [WORKSPACE_SCOPE_HEADER]: userId } : undefined,
  });
}

async function readVault(response: Response) {
  expect(response.status).toBe(200);
  return (await response.json()) as VaultResponse;
}

const userA = "vault-route-a";
const userB = "vault-route-b";

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await Promise.all([createUser(userA), createUser(userB)]);
});

beforeEach(() => {
  fixture.state.userId = userA;
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("GET /api/workspace/vault", () => {
  it("requires an authenticated session", async () => {
    fixture.state.userId = null;
    const response = await getVaultRoute(request());
    expect(response.status).toBe(401);
  });

  it("rejects a mismatched workspace scope header", async () => {
    fixture.state.userId = userA;
    const response = await getVaultRoute(request("", userB));
    expect(response.status).toBe(403);
  });

  it("returns the four seeded coming-soon rewards with no price or feature key", async () => {
    fixture.state.userId = userA;
    const response = await getVaultRoute(request());
    const body = await readVault(response);

    expect(body.count).toBe(4);
    expect(body.rewards).toHaveLength(4);
    expect(body.rewards.map((reward) => reward.slug)).toEqual([
      "advanced-insights",
      "ethos-ai",
      "exclusive-themes",
      "exclusive-challenges",
    ]);
    expect(body.rewards.map((reward) => reward.category)).toEqual([
      "insights",
      "ai",
      "themes",
      "challenges",
    ]);
    expect(body.rewards.map((reward) => reward.name)).toEqual([
      "Advanced Insights",
      "ETHOS AI",
      "Exclusive Themes",
      "Exclusive Challenges",
    ]);
    for (const reward of body.rewards) {
      expect(reward.availability).toBe("coming_soon");
      expect(reward.resolvePrice).toBeNull();
      expect(reward.featureKey).toBeNull();
      expect(reward.description.length).toBeGreaterThan(0);
      expect(reward.details.length).toBeGreaterThan(0);
    }
    expect(body.rewards[0]).toMatchObject({
      description:
        "Go beyond the numbers. Discover deeper patterns in your habits, understand your consistency and gain a clearer picture of your personal progress.",
      details: "Unlock more powerful ways to understand your journey through ETHOS.",
      icon: "advanced-insights",
    });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get(WORKSPACE_SCOPE_HEADER)).toBe(userA);
  });

  it("returns the same global catalogue for every signed-in user and ignores userId query params", async () => {
    fixture.state.userId = userA;
    const first = await readVault(await getVaultRoute(request("?userId=someone-else")));

    fixture.state.userId = userB;
    const second = await readVault(await getVaultRoute(request("?userId=someone-else")));

    expect(second).toEqual(first);
  });

  it("is read-only and leaves the catalogue unchanged", async () => {
    fixture.state.userId = userA;
    const before = await db.select().from(rewardsCatalogue);
    expect(before).toHaveLength(4);

    await getVaultRoute(request());
    await getVaultRoute(request());

    const after = await db.select().from(rewardsCatalogue);
    expect(after).toEqual(before);
  });

  it("seeds idempotently so repeated migration/seed runs keep four rows", async () => {
    await migrate(db, { migrationsFolder: "drizzle" });
    expect(await db.select().from(rewardsCatalogue)).toHaveLength(4);

    const migration = readFileSync("drizzle/0040_rewards_catalogue.sql", "utf8");
    const seed = migration.slice(migration.indexOf("INSERT OR IGNORE"));
    expect(seed.length).toBeGreaterThan(0);
    await libsqlClient.execute(seed);

    const rows = await db.select().from(rewardsCatalogue);
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((row) => row.slug)).size).toBe(4);
  });
});
