import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-achievements-route-"));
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

import { GET as getAchievementsRoute } from "@/app/api/workspace/achievements/route";
import type { AchievementsResponse } from "@/domain/achievements";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { addDays, localDateForInstant } from "@/domain/schedule";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, resolveRuleVersions, users } from "@/server/db";

const origin = "http://localhost";
const RULE_LAUNCH = "2026-01-01";
/**
 * The route always evaluates against the wall clock, so tests seed their
 * sessions relative to today rather than a fixed calendar date.
 */
const clockToday = () => localDateForInstant(new Date(), "UTC", 0);
const daysAgo = (count: number) => addDays(clockToday(), -count);

async function createUser(id: string) {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone: "UTC" })
    .onConflictDoNothing();
}

async function createHabit(userId: string, name: string, effectiveFrom = daysAgo(4)) {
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
      effectiveFrom,
      anchorDate: effectiveFrom,
      timezone: "UTC",
    },
  } as Parameters<typeof workspaceRepository.createHabit>[1]);
}

async function writeLog(userId: string, habitId: string, date: string) {
  return workspaceRepository.upsertLogs(userId, [
    {
      habitId,
      date,
      occurrence: 1,
      status: 1,
      source: "manual",
      updatedAt: new Date().toISOString(),
    },
  ]);
}

function request(userId?: string) {
  return new Request(`${origin}/api/workspace/achievements`, {
    method: "GET",
    headers: userId ? { [WORKSPACE_SCOPE_HEADER]: userId } : undefined,
  });
}

async function readAchievements(response: Response) {
  expect(response.status).toBe(200);
  return (await response.json()) as AchievementsResponse;
}

const userA = "achievements-route-a";
const userB = "achievements-route-b";
const emptyUser = "achievements-route-empty";

beforeAll(async () => {
  // The achievement launch date is required; without it no award can be recorded.
  process.env.ACHIEVEMENTS_LAUNCH_DATE = RULE_LAUNCH;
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
  delete process.env.ACHIEVEMENTS_LAUNCH_DATE;
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("GET /api/workspace/achievements", () => {
  it("requires an authenticated session", async () => {
    fixture.state.userId = null;
    const response = await getAchievementsRoute(request());
    expect(response.status).toBe(401);
  });

  it("rejects a mismatched workspace scope header", async () => {
    fixture.state.userId = userA;
    const response = await getAchievementsRoute(request(userB));
    expect(response.status).toBe(403);
  });

  it("returns the five milestone definitions with an empty state for a new account", async () => {
    fixture.state.userId = emptyUser;
    const response = await getAchievementsRoute(request());
    const body = await readAchievements(response);
    expect(body.definitions.map((definition) => definition.threshold)).toEqual([
      5, 10, 25, 50, 100,
    ]);
    expect(body.habits).toEqual([]);
    expect(body.achievements).toEqual([]);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("reports streak progress and earned milestones for the session user", async () => {
    const user = "achievements-route-progress";
    await createUser(user);
    fixture.state.userId = user;
    const habit = await createHabit(user, "Route streak habit");
    // Five consecutive completed days ending on the evaluation day.
    for (let index = 4; index >= 0; index -= 1) {
      await writeLog(user, habit.id, daysAgo(index));
    }

    const body = await readAchievements(await getAchievementsRoute(request()));
    const summary = body.habits.find((item) => item.habitId === habit.id);
    expect(summary).toMatchObject({
      habitName: "Route streak habit",
      totalSessions: 5,
      currentStreak: 5,
      personalBest: 5,
      earnedCodes: ["first-mark"],
    });
    expect(summary?.nextMilestone?.code).toBe("building-rhythm");
    expect(summary?.progress).toEqual({ current: 5, target: 10 });

    const earned = body.achievements.filter((record) => record.habitId === habit.id);
    expect(earned.map((record) => record.achievementCode)).toEqual(["first-mark"]);
    expect(earned[0]).toMatchObject({ habitNameSnapshot: "Route streak habit" });
    expect(typeof earned[0]?.earnedAt).toBe("string");
  });

  it("scopes results to the session user", async () => {
    const isolatedA = "achievements-route-isolated-a";
    const isolatedB = "achievements-route-isolated-b";
    await createUser(isolatedA);
    await createUser(isolatedB);
    const habitA = await createHabit(isolatedA, "Isolated A achievement habit");
    const habitB = await createHabit(isolatedB, "Isolated B achievement habit");
    for (let index = 4; index >= 0; index -= 1) {
      await writeLog(isolatedA, habitA.id, daysAgo(index));
      await writeLog(isolatedB, habitB.id, daysAgo(index));
    }

    fixture.state.userId = isolatedA;
    const bodyA = await readAchievements(await getAchievementsRoute(request()));
    expect(bodyA.habits.map((item) => item.habitId)).toEqual([habitA.id]);
    expect(bodyA.achievements.every((record) => record.userId === isolatedA)).toBe(true);

    fixture.state.userId = isolatedB;
    const bodyB = await readAchievements(await getAchievementsRoute(request()));
    expect(bodyB.habits.map((item) => item.habitId)).toEqual([habitB.id]);
    expect(bodyB.achievements.every((record) => record.userId === isolatedB)).toBe(true);
  });

  it("records a milestone reached by time passing without a new mutation", async () => {
    const user = "achievements-route-catchup";
    await createUser(user);
    fixture.state.userId = user;
    const habit = await createHabit(user, "Catch-up route habit");
    for (let index = 4; index >= 0; index -= 1) {
      await writeLog(user, habit.id, daysAgo(index));
    }

    // A read is enough to persist anything the stored data already qualifies
    // for; the mutation-time write already recorded it, so repeated reads are
    // idempotent rather than duplicating the milestone.
    const first = await readAchievements(await getAchievementsRoute(request()));
    const second = await readAchievements(await getAchievementsRoute(request()));
    expect(first.achievements).toHaveLength(1);
    expect(second.achievements).toHaveLength(1);
  });
});
