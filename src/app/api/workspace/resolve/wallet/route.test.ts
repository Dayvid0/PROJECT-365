import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-wallet-route-"));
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

import { GET as getWalletRoute } from "@/app/api/workspace/resolve/wallet/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import type { ResolveWalletResponse } from "@/domain/resolve";
import { resolveRepository } from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, resolveRuleVersions, users } from "@/server/db";

const origin = "http://localhost";
const RULE_LAUNCH = "2026-12-01";

async function createUser(id: string) {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone: "UTC" })
    .onConflictDoNothing();
}

async function createHabit(userId: string, name: string) {
  return workspaceRepository.createHabit(userId, {
    name,
    category: "health",
    color: "#237140",
    order: 0,
    isActive: true,
    kind: "check_in",
    schedule: {
      cadence: "daily",
      weekdays: [],
      timesPerDay: 1,
      dayStartMinute: 0,
      effectiveFrom: RULE_LAUNCH,
      anchorDate: RULE_LAUNCH,
      timezone: "UTC",
    },
  } as Parameters<typeof workspaceRepository.createHabit>[1]);
}

async function writeLog(
  userId: string,
  habitId: string,
  date: string,
  status: 0 | 0.5 | 1
) {
  return workspaceRepository.upsertLogs(userId, [
    {
      habitId,
      date,
      occurrence: 1,
      status,
      source: "manual",
      updatedAt: new Date().toISOString(),
    },
  ]);
}

function request(query = "", userId?: string) {
  return new Request(`${origin}/api/workspace/resolve/wallet${query}`, {
    method: "GET",
    headers: userId ? { [WORKSPACE_SCOPE_HEADER]: userId } : undefined,
  });
}

async function readWallet(response: Response) {
  expect(response.status).toBe(200);
  return (await response.json()) as ResolveWalletResponse;
}

const userA = "wallet-route-a";
const userB = "wallet-route-b";
const emptyUser = "wallet-route-empty";

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(resolveRuleVersions).values({
    version: 1,
    pointsPerQualifyingDay: 10,
    effectiveFromDate: RULE_LAUNCH,
    isActive: true,
  });
  await Promise.all([createUser(userA), createUser(userB), createUser(emptyUser)]);
});

beforeEach(() => {
  fixture.state.userId = userA;
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("GET /api/workspace/resolve/wallet", () => {
  it("requires an authenticated session", async () => {
    fixture.state.userId = null;
    const response = await getWalletRoute(request());
    expect(response.status).toBe(401);
  });

  it("rejects a mismatched workspace scope header", async () => {
    fixture.state.userId = userA;
    const response = await getWalletRoute(request("", userB));
    expect(response.status).toBe(403);
  });

  it("returns an empty ledger wallet with default pagination", async () => {
    fixture.state.userId = emptyUser;
    const response = await getWalletRoute(request());
    const body = await readWallet(response);
    expect(body).toEqual({
      summary: {
        availableBalance: 0,
        lifetimeEarned: 0,
        lifetimeSpent: 0,
        lifetimeReversed: 0,
      },
      activity: [],
      limit: 20,
      offset: 0,
      hasMore: false,
    });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get(WORKSPACE_SCOPE_HEADER)).toBe(emptyUser);
  });

  it("paginates newest-first activity and reports hasMore", async () => {
    fixture.state.userId = userA;
    const habit = await createHabit(userA, "Wallet pagination habit");
    await writeLog(userA, habit.id, "2026-12-02", 1);
    await writeLog(userA, habit.id, "2026-12-03", 1);
    await writeLog(userA, habit.id, "2026-12-04", 1);

    const firstResponse = await getWalletRoute(request("?limit=2&offset=0"));
    const first = await readWallet(firstResponse);
    expect(first.limit).toBe(2);
    expect(first.offset).toBe(0);
    expect(first.hasMore).toBe(true);
    expect(first.activity).toHaveLength(2);
    expect(first.summary).toMatchObject({ availableBalance: 30, lifetimeEarned: 30 });

    const secondResponse = await getWalletRoute(request("?limit=2&offset=2"));
    const second = await readWallet(secondResponse);
    expect(second.offset).toBe(2);
    expect(second.hasMore).toBe(false);
    expect(second.activity).toHaveLength(1);

    const ids = [...first.activity, ...second.activity].map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
    expect([...first.activity, ...second.activity].every((item) => item.amount === 10)).toBe(true);
    expect([...first.activity, ...second.activity].every((item) => item.type === "earn")).toBe(true);
    expect(
      [...first.activity, ...second.activity].every(
        (item) => item.habitName === "Wallet pagination habit" && item.explanation === "Habit completed"
      )
    ).toBe(true);
  });

  it("returns ledger aggregates, reversal activity and frozen habit-name snapshots", async () => {
    const user = "wallet-route-aggregates";
    await createUser(user);
    fixture.state.userId = user;
    const habit = await createHabit(user, "Original snapshot name");
    await writeLog(user, habit.id, "2026-12-05", 1);
    await writeLog(user, habit.id, "2026-12-06", 1);
    await workspaceRepository.deleteLog(user, {
      habitId: habit.id,
      date: "2026-12-06",
      occurrence: 1,
    });
    await workspaceRepository.updateHabit(user, habit.id, { name: "Renamed habit" });

    const response = await getWalletRoute(request());
    const body = await readWallet(response);
    expect(body.summary).toEqual({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeSpent: 0,
      lifetimeReversed: 10,
    });
    expect(body.activity).toHaveLength(3);
    const earn = body.activity.find(
      (item) => item.type === "earn" && item.habitDate === "2026-12-05"
    );
    const reversal = body.activity.find((item) => item.type === "reversal");
    expect(earn).toMatchObject({
      amount: 10,
      habitName: "Original snapshot name",
      habitDate: "2026-12-05",
      explanation: "Habit completed",
    });
    expect(body.activity.filter((item) => item.type === "earn")).toHaveLength(2);
    expect(
      body.activity
        .filter((item) => item.type === "earn")
        .every((item) => item.habitName === "Original snapshot name")
    ).toBe(true);
    expect(reversal).toMatchObject({
      amount: -10,
      habitName: "Original snapshot name",
      habitDate: "2026-12-06",
      explanation: "Habit completion reversed",
    });
    expect(typeof earn?.transactionDate).toBe("string");
    expect(Number.isNaN(Date.parse(earn!.transactionDate))).toBe(false);
  });

  it("scopes activity to the session user and ignores userId query params", async () => {
    const isolatedA = "wallet-route-isolated-a";
    const isolatedB = "wallet-route-isolated-b";
    await createUser(isolatedA);
    await createUser(isolatedB);
    const habitA = await createHabit(isolatedA, "Isolated A habit");
    const habitB = await createHabit(isolatedB, "Isolated B habit");
    await writeLog(isolatedA, habitA.id, "2026-12-07", 1);
    await writeLog(isolatedB, habitB.id, "2026-12-08", 1);

    fixture.state.userId = isolatedA;
    const responseA = await getWalletRoute(
      request(`?userId=${isolatedB}&limit=5&offset=0`)
    );
    const bodyA = await readWallet(responseA);
    expect(bodyA.activity).toHaveLength(1);
    expect(bodyA.activity[0]?.habitName).toBe("Isolated A habit");
    expect(bodyA.summary.availableBalance).toBe(10);

    fixture.state.userId = isolatedB;
    const responseB = await getWalletRoute(request("?userId=someone-else"));
    const bodyB = await readWallet(responseB);
    expect(bodyB.activity).toHaveLength(1);
    expect(bodyB.activity[0]?.habitName).toBe("Isolated B habit");
  });

  it("validates pagination bounds", async () => {
    fixture.state.userId = emptyUser;
    const tooLarge = await getWalletRoute(request("?limit=51"));
    expect(tooLarge.status).toBe(400);
    const zero = await getWalletRoute(request("?limit=0"));
    expect(zero.status).toBe(400);
    const negativeOffset = await getWalletRoute(request("?offset=-1"));
    expect(negativeOffset.status).toBe(400);
  });

  it("matches the ledger-derived service summary", async () => {
    fixture.state.userId = userA;
    const response = await getWalletRoute(request("?limit=1"));
    const body = await readWallet(response);
    const ledger = await resolveRepository.recomputeWalletFromLedger(userA);
    expect(body.summary).toEqual(ledger);
    expect(body.limit).toBe(1);
    expect(body.hasMore).toBe(true);
  });
});
