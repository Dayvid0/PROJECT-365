import { rmSync } from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/ethos-account-analytics-`);
  process.env.TURSO_DATABASE_URL = `file:${dir}/test.db`;
  return { dir, session: vi.fn() };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const afterTasks = vi.hoisted(() => [] as Array<(() => unknown) | Promise<unknown>>);
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (task: (() => unknown) | Promise<unknown>) => {
      afterTasks.push(task);
    },
  };
});
vi.mock("@/server/auth", () => ({ auth: { api: { getSession: fixture.session } } }));

import { DAY, HISTORY_DAYS, utcDay, type UsageWindow } from "@/domain/platform-analytics";
import OwnerUsagePage from "@/app/usage-dashboard/insights/page";
import OwnerAccountProfilePage from "@/app/usage-dashboard/users/[id]/page";
import { AccountDirectory } from "@/components/platform-analytics/account-directory";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { grantPerk } from "@/server/dal/perks-repository";
import { loadRegisteredUsers } from "@/server/dal/registered-users";
import { getWalletActivity } from "@/server/dal/resolve-repository";
import {
  db,
  accounts,
  focusSessions,
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  libsqlClient as client,
  readingBooks,
  readingSessions,
  resolveTransactions,
  restoreHistory,
  tasks,
  userAchievements,
  userPreferences,
  users,
} from "@/server/db";
import { decodeAccountRef, encodeAccountRef } from "@/server/platform-usage/account-ref";
import {
  loadActivationFunnel,
  loadFunnelAndCohorts,
  loadHabitFollowThrough,
  loadOwnerAccountProfile,
  loadResolveRewards,
  loadSignupCohorts,
} from "@/server/platform-usage/account-analytics";

const owner = "owner-account-id";
const member = "member-account-id";
const origin = "https://ethos.example";
const authAs = (id: string | null) =>
  fixture.session.mockResolvedValue(
    id ? { user: { id, email: "moderator@example.test" }, session: { userId: id } } : null
  );
const fixedWindow = (lastDayKey: string, days: 7 | 30 | 90 = 90): UsageWindow => {
  const lastDay = Date.parse(`${lastDayKey}T00:00:00Z`);
  return {
    days,
    start: lastDay - (days - 1) * DAY,
    end: lastDay + DAY,
    lastDay,
    floor: lastDay - (HISTORY_DAYS - 1) * DAY,
  };
};
const profilePage = (id: string) =>
  OwnerAccountProfilePage({ params: Promise.resolve({ id }) });
const dashboardPage = (params: Record<string, string> = {}) =>
  OwnerUsagePage({ searchParams: Promise.resolve(params) });
const windowEndingAt = (endMs: number, days: 7 | 30 | 90 = 7): UsageWindow => {
  const lastDay = Date.parse(`${utcDay(endMs - 1)}T00:00:00Z`);
  return {
    days,
    start: endMs - days * DAY,
    end: endMs,
    lastDay,
    floor: lastDay - (HISTORY_DAYS - 1) * DAY,
  };
};

async function seedOwnerAndMember() {
  await db.insert(users).values([
    { id: owner, name: "Owner Person", email: "owner@example.test", createdAt: new Date("2020-03-01T00:00:01Z") },
    { id: member, name: "Member Person", email: "member@example.test", createdAt: new Date("2020-02-29T23:59:59Z") },
  ]);
}

async function insertUser(
  id: string,
  overrides: Partial<typeof users.$inferInsert> = {}
) {
  await db.insert(users).values({
    id,
    name: `Person ${id}`,
    email: `${id}@example.test`,
    timezone: "UTC",
    createdAt: new Date("2026-01-05T10:00:00Z"),
    ...overrides,
  });
}

async function insertHabit(
  id: string,
  userId: string,
  overrides: Partial<typeof habits.$inferInsert> = {}
) {
  await db.insert(habits).values({
    id,
    userId,
    name: `Habit ${id}`,
    category: "health",
    color: "#123456",
    createdAt: new Date("2026-01-05T10:05:00Z"),
    ...overrides,
  });
}

async function insertSchedule(
  id: string,
  userId: string,
  habitId: string,
  overrides: Partial<typeof habitScheduleVersions.$inferInsert> = {}
) {
  await db.insert(habitScheduleVersions).values({
    id,
    userId,
    habitId,
    version: 1,
    effectiveFrom: "2026-01-01",
    cadence: "daily",
    weekdays: [],
    timesPerDay: 1,
    timezone: "UTC",
    anchorDate: "2026-01-01",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  });
}

async function insertLog(
  id: string,
  userId: string,
  habitId: string,
  date: string,
  overrides: Partial<typeof habitLogs.$inferInsert> = {}
) {
  await db.insert(habitLogs).values({
    id,
    userId,
    habitId,
    date,
    status: 1,
    occurrence: 1,
    source: "manual",
    updatedAt: new Date("2026-01-05T10:10:00Z"),
    ...overrides,
  });
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve("drizzle") });
});

beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM platform_events",
      "DELETE FROM platform_browser_consents",
      "DELETE FROM platform_errors",
      "DELETE FROM users",
    ],
    "write"
  );
  vi.stubEnv("DAYMARK_OWNER_ID", owner);
  vi.stubEnv("DAYMARK_USAGE_ENABLED", "true");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-test-only-with-at-least-thirty-two-characters");
  vi.stubEnv("MODERATOR_EMAILS", "moderator@example.test");
  vi.stubEnv("MODERATOR_CONTACT_EMAIL", "contact@example.test");
  fixture.session.mockReset();
  authAs(null);
});

afterEach(() => vi.unstubAllEnvs());

afterAll(() => {
  client.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("account analytics loaders", () => {
  it("loads the activation funnel from workspace records, honoring valid provenance and return windows", async () => {
    authAs(owner);
    const window = fixedWindow("2026-02-28", 90);

    await insertUser("funnel-a");
    await insertUser("funnel-b");
    await insertUser("funnel-c", { timezone: "America/Los_Angeles" });
    await insertUser("funnel-d", { createdAt: new Date("2026-02-23T10:00:00Z") });
    await insertUser("funnel-e");

    for (const id of ["funnel-a", "funnel-b", "funnel-c", "funnel-e"]) {
      await insertHabit(`habit-${id}`, id);
      await insertSchedule(`schedule-${id}`, id, `habit-${id}`);
    }
    await insertHabit("habit-funnel-d", "funnel-d", {
      createdAt: new Date("2026-02-23T10:05:00Z"),
    });
    await insertSchedule("schedule-funnel-d", "funnel-d", "habit-funnel-d", {
      effectiveFrom: "2026-02-01",
    });

    await insertLog("log-a", "funnel-a", "habit-funnel-a", "2026-01-05");
    await insertLog("log-b", "funnel-b", "habit-funnel-b", "2026-01-05");
    await insertLog("log-c", "funnel-c", "habit-funnel-c", "2026-01-05");
    await insertLog("log-d", "funnel-d", "habit-funnel-d", "2026-02-23");

    // E has a habit, but no valid check-in: import, restored, partial, and skip logs never qualify.
    await insertLog("log-e-import", "funnel-e", "habit-funnel-e", "2026-01-05", {
      source: "import",
    });
    await insertLog("log-e-restored", "funnel-e", "habit-funnel-e", "2026-01-06");
    await insertLog("log-e-partial", "funnel-e", "habit-funnel-e", "2026-01-07", {
      status: 0.5,
    });
    await insertLog("log-e-skip", "funnel-e", "habit-funnel-e", "2026-01-08", {
      isSkip: true,
    });
    await db.insert(restoreHistory).values({
      id: "restore-e",
      userId: "funnel-e",
      habitId: "habit-funnel-e",
      date: "2026-01-06",
    });

    // Meaningful activity on later local days: A via task, C via task across the UTC/local boundary.
    await db.insert(tasks).values([
      {
        id: "task-a",
        userId: "funnel-a",
        title: "Complete task A",
        status: "completed",
        completedAt: new Date("2026-01-07T12:00:00Z"),
      },
      {
        id: "task-c",
        userId: "funnel-c",
        title: "Complete task C",
        status: "completed",
        completedAt: new Date("2026-01-08T01:00:00Z"),
      },
    ]);

    const funnel = await loadActivationFunnel(window);
    expect(funnel).toEqual({
      state: "ready",
      data: {
        cohortWeek: null,
        registered: 5,
        firstHabit: { count: 5, rate: 1 },
        firstValidCheckIn: { count: 4, rateFromRegistered: 0.8, rateFromFirstHabit: 0.8 },
        return7: { eligible: 3, returned: 2, inProgress: 1, rate: 2 / 3 },
        return30: { eligible: 3, returned: 2, inProgress: 1, rate: 2 / 3 },
      },
    });

    const filtered = await loadActivationFunnel(window, "2026-01-05");
    expect(filtered).toEqual({
      state: "ready",
      data: {
        cohortWeek: "2026-01-05",
        registered: 4,
        firstHabit: { count: 4, rate: 1 },
        firstValidCheckIn: { count: 3, rateFromRegistered: 0.75, rateFromFirstHabit: 0.75 },
        return7: { eligible: 3, returned: 2, inProgress: 0, rate: 2 / 3 },
        return30: { eligible: 3, returned: 2, inProgress: 0, rate: 2 / 3 },
      },
    });

    const invalidCohort = await loadActivationFunnel(window, "not-a-date");
    expect(invalidCohort.state).toBe("ready");
    if (invalidCohort.state === "ready") {
      expect(invalidCohort.data.cohortWeek).toBeNull();
      expect(invalidCohort.data.registered).toBe(5);
    }
  });

  it("loads signup cohorts with complete and in-progress statuses", async () => {
    authAs(owner);
    const window = fixedWindow("2026-02-28", 90);

    await insertUser("cohort-a", {
      timezone: "America/Los_Angeles",
      createdAt: new Date("2026-01-05T02:00:00Z"),
    });
    await insertHabit("habit-cohort-a", "cohort-a");
    await insertSchedule("schedule-cohort-a", "cohort-a", "habit-cohort-a");
    // UTC signup week is 2026-01-05; local signup is 2026-01-04, so 2026-01-11 is local day 7.
    await insertLog("log-cohort-a", "cohort-a", "habit-cohort-a", "2026-01-11");

    await insertUser("cohort-b", { createdAt: new Date("2026-01-06T01:00:00Z") });
    await insertHabit("habit-cohort-b", "cohort-b");
    await insertSchedule("schedule-cohort-b", "cohort-b", "habit-cohort-b");

    await insertUser("cohort-c", { createdAt: new Date("2026-02-23T12:00:00Z") });
    await insertHabit("habit-cohort-c", "cohort-c", {
      createdAt: new Date("2026-02-23T12:05:00Z"),
    });
    await insertSchedule("schedule-cohort-c", "cohort-c", "habit-cohort-c", {
      effectiveFrom: "2026-02-01",
    });
    await insertLog("log-cohort-c", "cohort-c", "habit-cohort-c", "2026-02-23");

    const result = await loadSignupCohorts(window);
    expect(result).toEqual({
      state: "ready",
      data: [
        {
          weekStart: "2026-02-23",
          size: 1,
          week1: { eligible: 0, retained: 0, inProgress: 1, rate: null },
          week4: { eligible: 0, retained: 0, inProgress: 1, rate: null },
          later: { eligible: 0, retained: 0, inProgress: 1, rate: null },
          status: "in_progress",
        },
        {
          weekStart: "2026-01-05",
          size: 2,
          week1: { eligible: 2, retained: 1, inProgress: 0, rate: 0.5 },
          week4: { eligible: 2, retained: 0, inProgress: 0, rate: 0 },
          later: { eligible: 2, retained: 0, inProgress: 0, rate: 0 },
          status: "complete",
        },
      ],
    });
  });

  it("loads habit follow-through with account week start, exceptions, provenance, and archived exclusion", async () => {
    authAs(owner);
    await insertUser("follow-user");
    await db.insert(userPreferences).values({ userId: "follow-user", weekStartsOn: 0 });
    await insertHabit("follow-habit", "follow-user");
    await insertSchedule("follow-schedule", "follow-user", "follow-habit", {
      effectiveFrom: "2026-01-01",
    });
    await db.insert(habitScheduleExceptions).values([
      {
        id: "follow-skip",
        userId: "follow-user",
        habitId: "follow-habit",
        startDate: "2026-01-05",
        endDate: "2026-01-05",
        kind: "skip",
        createdAt: new Date("2026-01-04T00:00:00Z"),
      },
      {
        id: "follow-break",
        userId: "follow-user",
        habitId: "follow-habit",
        startDate: "2026-01-07",
        endDate: "2026-01-07",
        kind: "planned_break",
        createdAt: new Date("2026-01-04T00:00:00Z"),
      },
    ]);
    await insertLog("follow-log-1", "follow-user", "follow-habit", "2026-01-04");
    await insertLog("follow-log-2", "follow-user", "follow-habit", "2026-01-06", {
      source: "timer",
    });
    await insertLog("follow-log-3", "follow-user", "follow-habit", "2026-01-08", {
      status: 0.5,
    });
    await insertLog("follow-log-4", "follow-user", "follow-habit", "2026-01-09", {
      source: "import",
    });
    await insertLog("follow-log-5", "follow-user", "follow-habit", "2026-01-10");
    await db.insert(restoreHistory).values({
      id: "follow-restore",
      userId: "follow-user",
      habitId: "follow-habit",
      date: "2026-01-10",
    });

    await insertHabit("follow-archived", "follow-user", {
      isActive: false,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertSchedule("follow-archived-schedule", "follow-user", "follow-archived");
    await insertLog("follow-archived-log", "follow-user", "follow-archived", "2026-01-04");

    const result = await loadHabitFollowThrough(fixedWindow("2026-01-10", 7));
    expect(result).toEqual({
      state: "ready",
      data: {
        weeks: [
          {
            weekStart: "2026-01-04",
            planned: 3,
            completed: 2,
            partial: 1,
            missed: 0,
            pending: 0,
            rate: 2 / 3,
          },
        ],
        totals: { planned: 3, completed: 2, partial: 1, missed: 0, pending: 0, rate: 2 / 3 },
        habitsIncluded: 1,
        archivedHabitsExcluded: 1,
      },
    });
  });

  it("loads read-only Resolve and achievement rewards without changing ledger rows", async () => {
    authAs(owner);
    await insertUser("reward-user");
    await db.insert(resolveTransactions).values([
      {
        id: "tx-earn-1",
        userId: "reward-user",
        kind: "earn",
        amountResolve: 10,
        idempotencyKey: "tx-earn-1",
        createdAt: new Date("2026-01-10T12:00:00Z"),
      },
      {
        id: "tx-earn-2",
        userId: "reward-user",
        kind: "earn",
        amountResolve: 10,
        idempotencyKey: "tx-earn-2",
        createdAt: new Date("2026-01-11T12:00:00Z"),
      },
      {
        id: "tx-reversal",
        userId: "reward-user",
        kind: "reversal",
        amountResolve: -10,
        idempotencyKey: "tx-reversal",
        createdAt: new Date("2026-01-11T13:00:00Z"),
      },
      {
        id: "tx-adjustment",
        userId: "reward-user",
        kind: "adjustment",
        amountResolve: 5,
        idempotencyKey: "tx-adjustment",
        createdAt: new Date("2026-01-12T12:00:00Z"),
      },
      {
        id: "tx-spend",
        userId: "reward-user",
        kind: "spend",
        amountResolve: -4,
        idempotencyKey: "tx-spend",
        createdAt: new Date("2026-01-12T13:00:00Z"),
      },
      {
        id: "tx-refund",
        userId: "reward-user",
        kind: "refund",
        amountResolve: 4,
        idempotencyKey: "tx-refund",
        createdAt: new Date("2026-01-12T14:00:00Z"),
      },
      {
        id: "tx-out-of-range",
        userId: "reward-user",
        kind: "earn",
        amountResolve: 100,
        idempotencyKey: "tx-out-of-range",
        createdAt: new Date("2025-11-01T12:00:00Z"),
      },
    ]);
    await db.insert(userAchievements).values([
      {
        id: "ua-first",
        userId: "reward-user",
        habitId: "reward-habit",
        achievementCode: "first-mark",
        habitNameSnapshot: "Meditate",
        earnedDate: "2026-01-10",
        earnedAt: new Date("2026-01-10T13:00:00Z"),
        streakAtAward: 5,
      },
      {
        id: "ua-rooted",
        userId: "reward-user",
        habitId: "reward-habit",
        achievementCode: "rooted",
        habitNameSnapshot: "Meditate",
        earnedDate: "2026-01-11",
        earnedAt: new Date("2026-01-11T13:00:00Z"),
        streakAtAward: 25,
      },
      {
        id: "ua-unknown",
        userId: "reward-user",
        habitId: "reward-habit",
        achievementCode: "unknown-code",
        habitNameSnapshot: "Meditate",
        earnedDate: "2026-01-11",
        earnedAt: new Date("2026-01-11T14:00:00Z"),
        streakAtAward: 1,
      },
      {
        id: "ua-out-of-range",
        userId: "reward-user",
        habitId: "old-habit",
        achievementCode: "first-mark",
        habitNameSnapshot: "Old Habit",
        earnedDate: "2025-11-01",
        earnedAt: new Date("2025-11-01T13:00:00Z"),
        streakAtAward: 5,
      },
    ]);

    const beforeTransactions = JSON.stringify(
      (await client.execute("SELECT id, kind, amount_resolve FROM resolve_transactions ORDER BY id"))
        .rows
    );
    const beforeAchievements = JSON.stringify(
      (await client.execute("SELECT id, achievement_code FROM user_achievements ORDER BY id")).rows
    );

    const result = await loadResolveRewards(fixedWindow("2026-02-28", 90));
    expect(result).toEqual({
      state: "ready",
      data: {
        habitEarn: {
          grossEarned: 20,
          reversed: 10,
          adjustments: 5,
          netEarned: 15,
          earnCount: 2,
          reversalCount: 1,
        },
        transactions: [
          { day: "2026-01-10", kind: "earn", description: "Habit completed", amount: 10 },
          { day: "2026-01-11", kind: "earn", description: "Habit completed", amount: 10 },
          {
            day: "2026-01-11",
            kind: "reversal",
            description: "Habit completion reversed",
            amount: -10,
          },
          { day: "2026-01-12", kind: "adjustment", description: "Balance adjustment", amount: 5 },
        ],
        milestoneEarn: {
          state: "not_instrumented",
          note: expect.any(String),
        },
        spending: {
          state: "not_instrumented",
          note: expect.any(String),
        },
        achievements: {
          total: 3,
          byCode: [
            { code: "first-mark", name: "First Mark", count: 1 },
            { code: "rooted", name: "Rooted", count: 1 },
            { code: "unknown-code", name: "unknown-code", count: 1 },
          ],
        },
        trend: [
          { day: "2026-01-10", habitNet: 10, achievements: 1 },
          { day: "2026-01-11", habitNet: 0, achievements: 2 },
          { day: "2026-01-12", habitNet: 5, achievements: 0 },
        ],
      },
    });

    const afterTransactions = JSON.stringify(
      (await client.execute("SELECT id, kind, amount_resolve FROM resolve_transactions ORDER BY id"))
        .rows
    );
    const afterAchievements = JSON.stringify(
      (await client.execute("SELECT id, achievement_code FROM user_achievements ORDER BY id")).rows
    );
    expect(afterTransactions).toBe(beforeTransactions);
    expect(afterAchievements).toBe(beforeAchievements);
  });
});

describe("owner-only access", () => {
  it("requires an authenticated owner for every new loader", async () => {
    await seedOwnerAndMember();
    const window = fixedWindow("2026-02-28", 90);
    const ref = encodeAccountRef(owner);
    const loaders = [
      () => loadActivationFunnel(window),
      () => loadSignupCohorts(window),
      () => loadFunnelAndCohorts(window),
      () => loadHabitFollowThrough(window),
      () => loadResolveRewards(window),
      () => loadOwnerAccountProfile(ref),
    ];

    authAs(null);
    for (const load of loaders) {
      await expect(load()).rejects.toBeInstanceOf(UnauthorizedError);
    }

    authAs(member);
    for (const load of loaders) {
      await expect(load()).rejects.toBeInstanceOf(ForbiddenError);
    }

    authAs(owner);
    expect((await loadActivationFunnel(window)).state).toBe("ready");
    expect((await loadSignupCohorts(window)).state).toBe("ready");
    expect((await loadFunnelAndCohorts(window)).activationFunnel.state).toBe("ready");
    expect((await loadHabitFollowThrough(window)).state).toBe("ready");
    expect((await loadResolveRewards(window)).state).toBe("ready");
    expect((await loadOwnerAccountProfile(ref)).state).toBe("ready");
  });

  it("redirects unauthenticated profile requests and returns 404 for non-owners, missing users, and invalid refs", async () => {
    await seedOwnerAndMember();
    const target = "route-target";
    await insertUser(target, {
      name: "Route Target",
      email: "route-target@example.test",
      createdAt: new Date("2026-01-05T15:00:00Z"),
    });
    const ref = encodeAccountRef(target);

    authAs(null);
    await expect(profilePage(ref)).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("NEXT_REDIRECT")
    );

    authAs(member);
    await expect(profilePage(ref)).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("404")
    );

    authAs(owner);
    await expect(profilePage(encodeAccountRef("missing-user"))).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("404")
    );
    await expect(profilePage("not-a-valid-ref")).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("404")
    );
    await expect(profilePage("acct_!!!")).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("404")
    );

    const html = renderToStaticMarkup(await profilePage(ref));
    expect(html).toContain("Route Target");
    expect(html).toContain("route-target@example.test");
    expect(html.replaceAll("route-target@example.test", "")).not.toContain(target);
  });
});

describe("account profile", () => {
  it("loads and renders a profile from an opaque ref without leaking raw ids, emails, or tokens", async () => {
    await seedOwnerAndMember();
    const target = "profile-target";
    await insertUser(target, {
      name: "Profile Person",
      email: "profile-target@example.test",
      timezone: "America/Los_Angeles",
      createdAt: new Date("2026-01-05T15:00:00Z"),
    });
    await insertHabit("target-habit", target, {
      name: "Morning Walk",
      createdAt: new Date("2026-01-05T17:00:00Z"),
    });
    await insertSchedule("target-schedule", target, "target-habit", {
      effectiveFrom: "2026-01-01",
    });
    await insertLog("target-log", target, "target-habit", "2026-01-05");
    await db.insert(tasks).values({
      id: "target-task",
      userId: target,
      title: "Return activity",
      status: "completed",
      completedAt: new Date("2026-01-08T01:00:00Z"),
    });
    await db.insert(resolveTransactions).values([
      {
        id: "target-earn",
        userId: target,
        kind: "earn",
        amountResolve: 10,
        idempotencyKey: "target-earn",
        createdAt: new Date("2026-01-05T18:00:00Z"),
      },
      {
        id: "target-reversal",
        userId: target,
        kind: "reversal",
        amountResolve: -10,
        idempotencyKey: "target-reversal",
        createdAt: new Date("2026-01-06T18:00:00Z"),
      },
    ]);
    await db.insert(userAchievements).values({
      id: "target-achievement",
      userId: target,
      habitId: "target-habit",
      achievementCode: "first-mark",
      habitNameSnapshot: "Morning Walk",
      earnedDate: "2026-01-10",
      earnedAt: new Date("2026-01-10T12:00:00Z"),
      streakAtAward: 5,
    });
    await db.insert(accounts).values({
      id: "target-account-row",
      accountId: "provider-account",
      providerId: "credential",
      userId: target,
      accessToken: "secret-access-token-value",
    });

    authAs(owner);
    const ref = encodeAccountRef(target);
    expect(decodeAccountRef(ref)).toBe(target);
    expect(decodeAccountRef("not-a-ref")).toBeNull();
    expect(decodeAccountRef("acct_!!!")).toBeNull();

    const result = await loadOwnerAccountProfile(ref);
    expect(result).toEqual({
      state: "ready",
      data: {
        name: "Profile Person",
        createdAt: "2026-01-05T15:00:00.000Z",
        timezone: "America/Los_Angeles",
        signupWeek: "2026-01-05",
        firstHabitOn: "2026-01-05",
        firstValidCheckInOn: "2026-01-05",
        return7: { status: "returned", day: "2026-01-12" },
        return30: { status: "returned", day: "2026-02-04" },
        followThrough: expect.objectContaining({
          habitsIncluded: 1,
          archivedHabitsExcluded: 0,
        }),
        rewards: expect.objectContaining({
          habitEarn: expect.objectContaining({
            grossEarned: 10,
            reversed: 10,
            netEarned: 0,
            earnCount: 1,
            reversalCount: 1,
          }),
          achievements: { total: 1, byCode: [{ code: "first-mark", name: "First Mark", count: 1 }] },
        }),
        achievements: [
          {
            code: "first-mark",
            name: "First Mark",
            earnedDate: "2026-01-10",
            habitName: "Morning Walk",
            streak: 5,
          },
        ],
      },
    });
    if (result.state === "ready") {
      expect(result.data.followThrough.weeks.length).toBeGreaterThan(0);
      expect(result.data.followThrough.totals.planned).toBeGreaterThan(0);
    }

    const profileHtml = renderToStaticMarkup(await profilePage(ref));
    for (const expected of [
      "Profile Person",
      "America/Los_Angeles",
      "2026-01-05",
      "Returned",
      "First Mark",
      "Morning Walk",
      "Not yet instrumented",
    ]) {
      expect(profileHtml).toContain(expected);
    }
    for (const secret of [target, "secret-access-token-value"]) {
      expect(profileHtml.replaceAll("profile-target@example.test", "")).not.toContain(secret);
    }

    const directory = await loadRegisteredUsers();
    expect(directory.state).toBe("ready");
    if (directory.state === "ready") {
      const row = directory.accounts.find((account) => account.ref === ref);
      expect(row).toEqual({
        name: "Profile Person",
        signedUpOn: "2026-01-05",
        ref,
      });
      expect(row?.ref).not.toBe(target);
    }
    const directoryHtml = renderToStaticMarkup(
      <AccountDirectory directory={directory} window={fixedWindow("2026-02-28", 30)} />
    );
    expect(directoryHtml).toContain(`/usage-dashboard/users/${ref}`);
    expect(directoryHtml).toContain("Profile Person");
    expect(directoryHtml).not.toContain(target);
    expect(directoryHtml).not.toContain("profile-target@example.test");
  });

  it("returns missing for absent users and invalid refs, and falls back to UTC for invalid timezones", async () => {
    await seedOwnerAndMember();
    await insertUser("bad-timezone", {
      name: "Bad Timezone",
      timezone: "Invalid/Timezone",
      createdAt: new Date("2026-01-05T15:00:00Z"),
    });
    authAs(owner);

    expect(await loadOwnerAccountProfile(encodeAccountRef("does-not-exist"))).toEqual({
      state: "missing",
    });
    expect(await loadOwnerAccountProfile("not-a-ref")).toEqual({ state: "missing" });
    expect(await loadOwnerAccountProfile("acct_!!!")).toEqual({ state: "missing" });

    const profile = await loadOwnerAccountProfile(encodeAccountRef("bad-timezone"));
    expect(profile.state).toBe("ready");
    if (profile.state === "ready") {
      expect(profile.data.timezone).toBe("UTC");
    }
  });

  it("returns unavailable and renders a safe state when profile data cannot be read", async () => {
    await seedOwnerAndMember();
    const target = "unavailable-target";
    await insertUser(target, { name: "Unavailable Person" });
    const ref = encodeAccountRef(target);
    authAs(owner);

    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await client.execute("ALTER TABLE resolve_transactions RENAME TO simulated_outage");
    try {
      expect(await loadOwnerAccountProfile(ref)).toEqual({ state: "unavailable" });
      const html = renderToStaticMarkup(await profilePage(ref));
      expect(html).toContain("Account profile is unavailable. Refresh to try again.");
      expect(html).not.toContain("unavailable-target@example.test");
      expect(html).not.toContain(target);
    } finally {
      warning.mockRestore();
      await client.execute("ALTER TABLE simulated_outage RENAME TO resolve_transactions");
    }
  });
});

describe("dashboard account sections and regressions", () => {
  it("keeps account sections independent when rewards tables are unavailable", async () => {
    await seedOwnerAndMember();
    authAs(owner);
    const window = fixedWindow("2026-02-28", 90);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await client.execute("ALTER TABLE resolve_transactions RENAME TO simulated_outage");
    try {
      expect(await loadResolveRewards(window)).toEqual({ state: "unavailable" });
      const activation = await loadActivationFunnel(window);
      expect(activation.state).toBe("ready");

      const html = renderToStaticMarkup(await dashboardPage());
      expect(html).toContain("No observations yet");
      expect(html).toContain("What broke?");
      expect(html).toContain("From landing to check-in");
      expect(html).toContain("Registered users");
      expect(html).toContain("Owner Person");
      expect(html).toContain("Member Person");
      expect(html).toContain("Resolve and achievement reporting is unavailable.");
    } finally {
      warning.mockRestore();
      await client.execute("ALTER TABLE simulated_outage RENAME TO resolve_transactions");
    }
  });

  it("renders new account sections alongside all existing browser sections without raw identifiers", async () => {
    await seedOwnerAndMember();
    authAs(owner);
    const html = renderToStaticMarkup(await dashboardPage());
    for (const expected of [
      "No observations yet",
      "Registered users",
      "What broke?",
      "From landing to check-in",
      "Visit frequency",
      "Activation funnel",
      "Signup cohorts",
      "Habit follow-through",
      "Read-only rewards reporting",
      "Resolve &amp; achievements",
      "Owner Person",
      "Member Person",
    ]) {
      expect(html).toContain(expected);
    }
    for (const privateValue of [owner, member, "owner@example.test", "member@example.test"]) {
      expect(html).not.toContain(privateValue);
    }
    expect(html).toContain(`/usage-dashboard/users/${encodeAccountRef(owner)}`);
    expect(html.indexOf("From landing to check-in")).toBeLessThan(html.indexOf("Activation funnel"));
    expect(html.indexOf("Read-only rewards reporting")).toBeLessThan(
      html.indexOf("Privacy-first measurement")
    );
  });

  it("shows the invalid-period state for bad dashboard ranges while keeping the new sections wired", async () => {
    await seedOwnerAndMember();
    authAs(owner);
    const invalid = renderToStaticMarkup(await dashboardPage({ range: "invalid" }));
    expect(invalid).toContain("Invalid reporting period");
    const through = utcDay(Date.now() - DAY);
    const html = renderToStaticMarkup(await dashboardPage({ range: "7", through, cohort: "bad-date" }));
    expect(html).toContain("Activation funnel");
    expect(html).toContain("No observations yet");
  });
});

describe("complete-local-day observation windows", () => {
  it("keeps today's unfinished opportunity pending and counts yesterday as missed for a UTC-8 user", async () => {
    authAs(owner);
    await insertUser("la-pending-user", {
      timezone: "America/Los_Angeles",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertHabit("la-pending-habit", "la-pending-user");
    await insertSchedule("la-pending-schedule", "la-pending-user", "la-pending-habit", {
      effectiveFrom: "2026-01-01",
    });

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-10T20:00:00.000Z"));
      const result = await loadHabitFollowThrough(windowEndingAt(Date.now(), 7));
      expect(result).toEqual({
        state: "ready",
        data: {
          weeks: [
            {
              weekStart: "2025-12-29",
              planned: 1,
              completed: 0,
              partial: 0,
              missed: 1,
              pending: 0,
              rate: 0,
            },
            {
              weekStart: "2026-01-05",
              planned: 5,
              completed: 0,
              partial: 0,
              missed: 5,
              pending: 1,
              rate: 0,
            },
          ],
          totals: { planned: 6, completed: 0, partial: 0, missed: 6, pending: 1, rate: 0 },
          habitsIncluded: 1,
          archivedHabitsExcluded: 0,
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("excludes the partial first local day and keeps the partial last local day pending for a historical window", async () => {
    authAs(owner);
    await insertUser("la-historical-user", {
      timezone: "America/Los_Angeles",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertHabit("la-historical-habit", "la-historical-user");
    await insertSchedule("la-historical-schedule", "la-historical-user", "la-historical-habit", {
      effectiveFrom: "2026-01-01",
    });

    const result = await loadHabitFollowThrough(fixedWindow("2026-01-10", 7));
    expect(result).toEqual({
      state: "ready",
      data: {
        weeks: [
          {
            weekStart: "2025-12-29",
            planned: 1,
            completed: 0,
            partial: 0,
            missed: 1,
            pending: 0,
            rate: 0,
          },
          {
            weekStart: "2026-01-05",
            planned: 5,
            completed: 0,
            partial: 0,
            missed: 5,
            pending: 1,
            rate: 0,
          },
        ],
        totals: { planned: 6, completed: 0, partial: 0, missed: 6, pending: 1, rate: 0 },
        habitsIncluded: 1,
        archivedHabitsExcluded: 0,
      },
    });
  });

  it("counts a UTC+14 account's current local day as completed when it is two days ahead of the UTC window day", async () => {
    authAs(owner);
    await insertUser("kiritimati-user", {
      timezone: "Pacific/Kiritimati",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertHabit("kiritimati-habit", "kiritimati-user");
    await insertSchedule("kiritimati-schedule", "kiritimati-user", "kiritimati-habit", {
      effectiveFrom: "2026-01-01",
    });
    // At the fixed instant below, Kiritimati (UTC+14) is already on local
    // 2026-01-12 — two days ahead of the window's UTC last day (2026-01-10).
    await insertLog("kiritimati-log", "kiritimati-user", "kiritimati-habit", "2026-01-12");

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-11T12:00:00.000Z"));
      const result = await loadHabitFollowThrough({
        ...fixedWindow("2026-01-10", 7),
        end: Date.now(),
      });
      expect(result).toEqual({
        state: "ready",
        data: {
          weeks: [
            {
              weekStart: "2026-01-05",
              planned: 7,
              completed: 0,
              partial: 0,
              missed: 7,
              pending: 0,
              rate: 0,
            },
            {
              weekStart: "2026-01-12",
              planned: 1,
              completed: 1,
              partial: 0,
              missed: 0,
              pending: 0,
              rate: 1,
            },
          ],
          totals: { planned: 8, completed: 1, partial: 0, missed: 7, pending: 0, rate: 0.125 },
          habitsIncluded: 1,
          archivedHabitsExcluded: 0,
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("account profile complete-local-day milestones", () => {
  it("keeps return7 in progress and today's opportunities pending until the local day ends", async () => {
    await seedOwnerAndMember();
    const target = "clock-profile-target";
    await insertUser(target, {
      name: "Clock Person",
      timezone: "UTC",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertHabit("clock-habit", target, {
      createdAt: new Date("2026-01-01T00:05:00Z"),
    });
    await insertSchedule("clock-schedule", target, "clock-habit", {
      effectiveFrom: "2026-01-01",
    });
    await insertLog("clock-log", target, "clock-habit", "2026-01-01");
    authAs(owner);
    const ref = encodeAccountRef(target);

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-08T12:00:00.000Z"));
      const before = await loadOwnerAccountProfile(ref);
      expect(before.state).toBe("ready");
      if (before.state === "ready") {
        expect(before.data.return7).toEqual({ status: "in_progress", day: "2026-01-08" });
        expect(before.data.followThrough.totals.pending).toBe(0);
        expect(
          before.data.followThrough.weeks.find((week) => week.weekStart === "2026-01-05")
        ).toEqual({
          weekStart: "2026-01-05",
          planned: 3,
          completed: 0,
          partial: 0,
          missed: 3,
          pending: 0,
          rate: 0,
        });
      }

      vi.setSystemTime(new Date("2026-01-09T00:00:00.000Z"));
      const atMidnight = await loadOwnerAccountProfile(ref);
      expect(atMidnight.state).toBe("ready");
      if (atMidnight.state === "ready") {
        expect(atMidnight.data.return7).toEqual({ status: "not_returned", day: "2026-01-08" });
        expect(atMidnight.data.followThrough.totals.pending).toBe(0);
        expect(
          atMidnight.data.followThrough.weeks.find((week) => week.weekStart === "2026-01-05")
        ).toEqual({
          weekStart: "2026-01-05",
          planned: 4,
          completed: 0,
          partial: 0,
          missed: 4,
          pending: 0,
          rate: 0,
        });
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("shared activation dataset", () => {
  it("returns funnel and cohorts from one shared read and rejects non-Monday cohort keys", async () => {
    authAs(owner);
    const window = fixedWindow("2026-02-28", 90);
    await insertUser("shared-user", {
      createdAt: new Date("2026-01-05T10:00:00Z"),
    });
    await insertHabit("shared-habit", "shared-user");
    await insertSchedule("shared-schedule", "shared-user", "shared-habit");
    await insertLog("shared-log", "shared-user", "shared-habit", "2026-01-05");

    const batchSpy = vi.spyOn(db, "batch");
    try {
      const report = await loadFunnelAndCohorts(window, "2026-01-05");
      expect(batchSpy).toHaveBeenCalledTimes(1);
      expect(report.activationFunnel).toEqual({
        state: "ready",
        data: {
          cohortWeek: "2026-01-05",
          registered: 1,
          firstHabit: { count: 1, rate: 1 },
          firstValidCheckIn: { count: 1, rateFromRegistered: 1, rateFromFirstHabit: 1 },
          return7: { eligible: 1, returned: 0, inProgress: 0, rate: 0 },
          return30: { eligible: 1, returned: 0, inProgress: 0, rate: 0 },
        },
      });
      expect(report.signupCohorts).toEqual({
        state: "ready",
        data: [
          {
            weekStart: "2026-01-05",
            size: 1,
            week1: { eligible: 1, retained: 0, inProgress: 0, rate: 0 },
            week4: { eligible: 1, retained: 0, inProgress: 0, rate: 0 },
            later: { eligible: 1, retained: 0, inProgress: 0, rate: 0 },
            status: "complete",
          },
        ],
      });

      const tuesday = await loadFunnelAndCohorts(window, "2026-01-06");
      expect(tuesday.activationFunnel.state).toBe("ready");
      if (tuesday.activationFunnel.state === "ready") {
        expect(tuesday.activationFunnel.data.cohortWeek).toBeNull();
        expect(tuesday.activationFunnel.data.registered).toBe(1);
      }
    } finally {
      batchSpy.mockRestore();
    }
  });

  it("returns unavailable for both sections when the shared dataset load fails", async () => {
    authAs(owner);
    const window = fixedWindow("2026-02-28", 90);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await client.execute("ALTER TABLE restore_history RENAME TO simulated_outage");
    try {
      const report = await loadFunnelAndCohorts(window);
      expect(report).toEqual({
        activationFunnel: { state: "unavailable" },
        signupCohorts: { state: "unavailable" },
      });
    } finally {
      warning.mockRestore();
      await client.execute("ALTER TABLE simulated_outage RENAME TO restore_history");
    }
  });
});

describe("meaningful activity loader mapping", () => {
  it("counts completed focus sessions and reading sessions as later-day meaningful activity", async () => {
    authAs(owner);
    const window = fixedWindow("2026-02-28", 90);

    await insertUser("focus-user");
    await insertHabit("focus-habit", "focus-user");
    await insertSchedule("focus-schedule", "focus-user", "focus-habit");
    await insertLog("focus-log", "focus-user", "focus-habit", "2026-01-05");
    await db.insert(focusSessions).values({
      id: "focus-session",
      userId: "focus-user",
      status: "completed",
      kind: "focus",
      startedAt: new Date("2026-01-07T12:00:00Z"),
    });

    await insertUser("reading-user");
    await insertHabit("reading-habit", "reading-user");
    await insertSchedule("reading-schedule", "reading-user", "reading-habit");
    await insertLog("reading-log", "reading-user", "reading-habit", "2026-01-05");
    await db.insert(readingBooks).values({
      id: "reading-book",
      userId: "reading-user",
      title: "A Book",
      author: "An Author",
      totalPages: 200,
    });
    await db.insert(readingSessions).values({
      id: "reading-session",
      userId: "reading-user",
      bookId: "reading-book",
      date: "2026-01-08",
      startPage: 1,
      endPage: 20,
      pagesRead: 19,
      minutes: 15,
    });

    const funnel = await loadActivationFunnel(window);
    expect(funnel).toEqual({
      state: "ready",
      data: {
        cohortWeek: null,
        registered: 2,
        firstHabit: { count: 2, rate: 1 },
        firstValidCheckIn: { count: 2, rateFromRegistered: 1, rateFromFirstHabit: 1 },
        return7: { eligible: 2, returned: 2, inProgress: 0, rate: 1 },
        return30: { eligible: 2, returned: 2, inProgress: 0, rate: 1 },
      },
    });
  });
});

describe("profile 90 complete local day range", () => {
  it("uses exactly 90 complete local days and ignores a log on the current local day", async () => {
    authAs(owner);
    const cases = [
      {
        id: "range-utc",
        timezone: "UTC",
        today: "2026-01-10",
        firstWeekStart: "2025-10-06",
        firstWeekPlanned: 1,
        lastWeekStart: "2026-01-05",
        lastWeekPlanned: 5,
      },
      {
        id: "range-la",
        timezone: "America/Los_Angeles",
        today: "2026-01-10",
        firstWeekStart: "2025-10-06",
        firstWeekPlanned: 1,
        lastWeekStart: "2026-01-05",
        lastWeekPlanned: 5,
      },
      {
        id: "range-kiritimati",
        timezone: "Pacific/Kiritimati",
        today: "2026-01-11",
        firstWeekStart: "2025-10-13",
        firstWeekPlanned: 7,
        lastWeekStart: "2026-01-05",
        lastWeekPlanned: 6,
      },
      {
        id: "range-sydney",
        timezone: "Australia/Sydney",
        today: "2026-01-11",
        firstWeekStart: "2025-10-13",
        firstWeekPlanned: 7,
        lastWeekStart: "2026-01-05",
        lastWeekPlanned: 6,
      },
    ];
    for (const c of cases) {
      await insertUser(c.id, {
        timezone: c.timezone,
        createdAt: new Date("2025-08-01T00:00:00Z"),
      });
      await insertHabit(`habit-${c.id}`, c.id, {
        createdAt: new Date("2025-08-01T00:05:00Z"),
      });
      await insertSchedule(`schedule-${c.id}`, c.id, `habit-${c.id}`, {
        effectiveFrom: "2025-09-01",
      });
      await insertLog(`log-${c.id}`, c.id, `habit-${c.id}`, c.today);
    }

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-10T20:00:00.000Z"));
      for (const c of cases) {
        const result = await loadOwnerAccountProfile(encodeAccountRef(c.id));
        expect(result.state, c.id).toBe("ready");
        if (result.state !== "ready") continue;
        const followThrough = result.data.followThrough;
        expect(followThrough.totals.planned, `${c.id} planned`).toBe(90);
        expect(followThrough.totals.pending, `${c.id} pending`).toBe(0);
        expect(followThrough.totals.completed, `${c.id} completed`).toBe(0);
        expect(followThrough.weeks[0]!.weekStart, `${c.id} first week`).toBe(c.firstWeekStart);
        expect(followThrough.weeks[0]!.planned, `${c.id} first week planned`).toBe(
          c.firstWeekPlanned
        );
        expect(followThrough.weeks.at(-1)!.weekStart, `${c.id} last week`).toBe(c.lastWeekStart);
        expect(followThrough.weeks.at(-1)!.planned, `${c.id} last week planned`).toBe(
          c.lastWeekPlanned
        );
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("archived-habit disclosure", () => {
  it("shows the empty copy and archived count for a user with only an archived habit", async () => {
    await seedOwnerAndMember();
    const target = "archived-only-user";
    await insertUser(target, { createdAt: new Date("2026-01-01T00:00:00Z") });
    await insertHabit("archived-only-habit", target, {
      isActive: false,
      createdAt: new Date("2026-01-01T00:05:00Z"),
    });
    await insertSchedule("archived-only-schedule", target, "archived-only-habit", {
      effectiveFrom: "2025-09-01",
    });
    authAs(owner);
    const ref = encodeAccountRef(target);

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-10T20:00:00.000Z"));
      const profileHtml = renderToStaticMarkup(await profilePage(ref));
      expect(profileHtml).toContain(
        "No scheduled habit opportunities for active habits in this period."
      );
      expect(profileHtml).toContain("1 archived habit excluded from follow-through.");

      const dashboardHtml = renderToStaticMarkup(await dashboardPage());
      expect(dashboardHtml).toContain(
        "No scheduled habit opportunities for active habits in this period."
      );
      expect(dashboardHtml).toContain("1 archived habit excluded from follow-through.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the archived count line visible alongside a populated follow-through table", async () => {
    await seedOwnerAndMember();
    const target = "populated-disclosure-user";
    await insertUser(target, { createdAt: new Date("2026-01-01T00:00:00Z") });
    await insertHabit("populated-active-habit", target, {
      createdAt: new Date("2026-01-01T00:05:00Z"),
    });
    await insertSchedule("populated-active-schedule", target, "populated-active-habit", {
      effectiveFrom: "2025-09-01",
    });
    await insertHabit("populated-archived-habit", target, {
      isActive: false,
      createdAt: new Date("2026-01-01T00:05:00Z"),
    });
    await insertSchedule("populated-archived-schedule", target, "populated-archived-habit", {
      effectiveFrom: "2025-09-01",
    });
    authAs(owner);
    const ref = encodeAccountRef(target);

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-10T20:00:00.000Z"));
      const profileHtml = renderToStaticMarkup(await profilePage(ref));
      expect(profileHtml).toContain("1 archived habit excluded from follow-through.");
      expect(profileHtml).not.toContain(
        "No scheduled habit opportunities for active habits in this period."
      );

      const dashboardHtml = renderToStaticMarkup(await dashboardPage());
      expect(dashboardHtml).toContain("1 archived habit excluded from follow-through.");
      expect(dashboardHtml).not.toContain(
        "No scheduled habit opportunities for active habits in this period."
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("profile rewards adjustments and ledger rows", () => {
  it("keeps an owner perk credit in the wallet and history but out of both habit reports", async () => {
    await seedOwnerAndMember();
    authAs(owner);
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const grant = await grantPerk({
      userId: member,
      actorId: owner,
      perkKey: "resolve_currency",
      durationDays: null,
      amount: 25,
      idempotencyKey: "analytics-credit",
    });
    const day = grant.grantedAt.slice(0, 10);
    const ref = encodeAccountRef(member);
    const insights = await loadResolveRewards(fixedWindow(day, 7));
    const profile = await loadOwnerAccountProfile(ref);
    expect(await getWalletActivity(member)).toMatchObject({
      summary: { availableBalance: 25, lifetimeEarned: 25 },
      activity: [{ type: "adjustment", amount: 25, explanation: "Balance adjustment" }],
    });
    if (insights.state !== "ready" || profile.state !== "ready") {
      throw new Error("Expected both rewards reports to be ready");
    }
    expect(insights.data).toEqual(profile.data.rewards);
    expect(insights.data.habitEarn).toEqual({
      grossEarned: 0,
      reversed: 0,
      adjustments: 0,
      netEarned: 0,
      earnCount: 0,
      reversalCount: 0,
    });
    expect(insights.data.trend).toEqual([{ day, habitNet: 0, achievements: 0 }]);
    expect(insights.data.transactions).toEqual([
      { day, kind: "adjustment", description: "Owner perk credit (not habit earnings)", amount: 25 },
    ]);

    const html = renderToStaticMarkup(
      await OwnerAccountProfilePage({
        params: Promise.resolve({ id: ref }),
        searchParams: Promise.resolve({ tab: "rewards" }),
      })
    );
    expect(html).toMatch(/>\s*Resolve Balance\s*(?:<[^>]+>\s*)+25\s*</);
    expect(html).toContain("<th>Adjustments</th><td>0</td>");
    expect(html).toContain("<th>Net earned</th><td>0</td>");
    expect(html).toContain(
      "<td>Adjustment</td><td>Owner perk credit (not habit earnings)</td><td>+25</td>"
    );
    const output = JSON.stringify([insights, profile, html]);
    for (const id of [owner, member, grant.id, grant.resolveTxId, "analytics-credit"]) {
      expect(id).toBeTruthy();
      expect(output).not.toContain(id);
    }
  });

  it("reports signed adjustments and renders habit RESOLVE ledger activity", async () => {
    await seedOwnerAndMember();
    const target = "adjustment-user";
    await insertUser(target, { createdAt: new Date("2026-01-05T10:00:00Z") });
    await db.insert(resolveTransactions).values([
      {
        id: "adjust-earn",
        userId: target,
        kind: "earn",
        amountResolve: 10,
        idempotencyKey: "adjust-earn",
        createdAt: new Date("2026-01-05T12:00:00Z"),
      },
      {
        id: "adjust-reversal",
        userId: target,
        kind: "reversal",
        amountResolve: -10,
        idempotencyKey: "adjust-reversal",
        createdAt: new Date("2026-01-06T12:00:00Z"),
      },
      {
        id: "adjust-plus",
        userId: target,
        kind: "adjustment",
        amountResolve: 5,
        idempotencyKey: "adjust-plus",
        createdAt: new Date("2026-01-07T12:00:00Z"),
      },
      {
        id: "adjust-minus",
        userId: target,
        kind: "adjustment",
        amountResolve: -3,
        idempotencyKey: "adjust-minus",
        createdAt: new Date("2026-01-08T12:00:00Z"),
      },
    ]);
    authAs(owner);
    const ref = encodeAccountRef(target);

    const result = await loadOwnerAccountProfile(ref);
    expect(result.state).toBe("ready");
    if (result.state === "ready") {
      expect(result.data.rewards.habitEarn).toEqual({
        grossEarned: 10,
        reversed: 10,
        adjustments: 2,
        netEarned: 2,
        earnCount: 1,
        reversalCount: 1,
      });
      expect(result.data.rewards.transactions).toEqual([
        { day: "2026-01-05", kind: "earn", description: "Habit completed", amount: 10 },
        {
          day: "2026-01-06",
          kind: "reversal",
          description: "Habit completion reversed",
          amount: -10,
        },
        { day: "2026-01-07", kind: "adjustment", description: "Balance adjustment", amount: 5 },
        { day: "2026-01-08", kind: "adjustment", description: "Balance adjustment", amount: -3 },
      ]);
      expect(
        result.data.rewards.transactions.reduce((sum, row) => sum + row.amount, 0)
      ).toBe(result.data.rewards.habitEarn.netEarned);
    }

    const html = renderToStaticMarkup(await profilePage(ref));
    for (const expected of ["Adjustments", "Balance adjustment", "+5", "-3", "Net earned"]) {
      expect(html).toContain(expected);
    }
  });
});

describe("profile first valid check-in gating", () => {
  it("does not treat a log before the first habit creation as the first valid check-in", async () => {
    await seedOwnerAndMember();
    const target = "gated-checkin-user";
    await insertUser(target, { createdAt: new Date("2026-01-01T00:00:00Z") });
    await insertHabit("gated-checkin-habit", target, {
      createdAt: new Date("2026-01-10T10:00:00Z"),
    });
    await insertSchedule("gated-checkin-schedule", target, "gated-checkin-habit", {
      effectiveFrom: "2026-01-01",
    });
    await insertLog("gated-checkin-log", target, "gated-checkin-habit", "2026-01-05");
    authAs(owner);
    const ref = encodeAccountRef(target);

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-20T12:00:00.000Z"));
      const profile = await loadOwnerAccountProfile(ref);
      expect(profile.state).toBe("ready");
      if (profile.state === "ready") {
        expect(profile.data.firstHabitOn).toBe("2026-01-10");
        expect(profile.data.firstValidCheckInOn).toBeNull();
        expect(profile.data.return7).toEqual({ status: "not_started", day: null });
      }
    } finally {
      vi.useRealTimers();
    }

    const funnel = await loadActivationFunnel(fixedWindow("2026-01-20", 90));
    expect(funnel.state).toBe("ready");
    if (funnel.state === "ready") {
      expect(funnel.data.firstValidCheckIn.count).toBe(0);
    }
  });
});
