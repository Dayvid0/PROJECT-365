import { rmSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/ethos-owner-console-`);
  process.env.TURSO_DATABASE_URL = `file:${dir}/test.db`;
  return { dir, session: vi.fn() };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/auth", () => ({ auth: { api: { getSession: fixture.session } } }));

import { addDays } from "@/domain/schedule";
import { OWNER_KPI_DEFINITIONS } from "@/domain/owner-console";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import * as ownerAudit from "@/server/dal/owner-audit";
import {
  db,
  focusSessions,
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  libsqlClient as client,
  ownerAuditLog,
  readingBooks,
  readingSessions,
  resolveTransactions,
  resolveWallets,
  restoreBaseline,
  restoreHistory,
  sessions,
  tasks,
  userAchievements,
  userPerks,
  userPreferences,
  users,
} from "@/server/db";
import { encodeAccountRef } from "@/server/platform-usage/account-ref";
import { loadConsoleUsers } from "@/server/platform-usage/console-users";
import { loadOwnerConsoleProfile } from "@/server/platform-usage/owner-profile";
import { loadOwnerOverview } from "@/server/platform-usage/owner-overview";
import { loadOwnerUsers, type OwnerUsersQuery } from "@/server/platform-usage/owner-users";

/**
 * The platform owner is account `u11`, so the twelve seeded accounts are also
 * the twelve accounts the console lists: no extra fixture row skews the counts.
 */
const owner = "u11";
const member = "not-an-owner";
const TIMEZONE = "Africa/Kampala";
const NOW = new Date("2026-06-15T12:00:00.000Z");
const TODAY = "2026-06-15";

const authAs = (id: string | null) =>
  fixture.session.mockResolvedValue(
    id ? { user: { id, email: "moderator@example.test" }, session: { userId: id } } : null
  );

const dayKey = (offset: number) => addDays(TODAY, -offset);

function secondOccurrence(userId: string, offset: number) {
  return {
    id: `second-${userId}-${offset}`,
    userId,
    habitId: `habit-${userId}`,
    date: dayKey(offset),
    occurrence: 2,
    status: 1,
  };
}

interface SeedUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** Consecutive completed scheduled days ending today (0 = no habits at all). */
  streak: number;
}

const SEED_USERS: readonly SeedUser[] = [
  { id: "u01", name: "Amina Nakato", email: "amina@example.test", createdAt: "2026-01-10T08:00:00.000Z", streak: 8 },
  { id: "u02", name: "Brian Okello", email: "brian@example.test", createdAt: "2026-02-15T08:00:00.000Z", streak: 7 },
  { id: "u03", name: "Carla Mwangi", email: "carla@example.test", createdAt: "2026-03-20T08:00:00.000Z", streak: 3 },
  { id: "u04", name: "David Kato", email: "david@example.test", createdAt: "2026-04-05T08:00:00.000Z", streak: 0 },
  { id: "u05", name: "Eva Namuli", email: "eva@example.test", createdAt: "2026-05-01T08:00:00.000Z", streak: 12 },
  { id: "u06", name: "Farida Achieng", email: "farida@example.test", createdAt: "2026-06-12T09:00:00.000Z", streak: 2 },
  { id: "u07", name: "Grace Atim", email: "grace@example.test", createdAt: "2026-06-14T09:00:00.000Z", streak: 0 },
  { id: "u08", name: "Henry Tumusiime", email: "henry@example.test", createdAt: "2025-12-01T09:00:00.000Z", streak: 9 },
  { id: "u09", name: "Irene Nakimuli", email: "irene@example.test", createdAt: "2025-11-20T09:00:00.000Z", streak: 0 },
  { id: "u10", name: "Joseph Kirabo", email: "joseph@example.test", createdAt: "2025-10-10T09:00:00.000Z", streak: 1 },
  { id: "u11", name: "Kevin Lubega", email: "kevin@example.test", createdAt: "2025-09-09T09:00:00.000Z", streak: 0 },
  { id: "u12", name: "Lydia Namusoke", email: "lydia@example.test", createdAt: "2026-06-10T09:00:00.000Z", streak: 4 },
];

async function seedFixture() {
  await db.insert(users).values(
    SEED_USERS.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      timezone: TIMEZONE,
      createdAt: new Date(user.createdAt),
      updatedAt: new Date(user.createdAt),
    }))
  );

  for (const spec of SEED_USERS) {
    if (spec.streak === 0) continue;
    const habitId = `habit-${spec.id}`;
    await db.insert(habits).values({
      id: habitId,
      userId: spec.id,
      name: `Habit ${spec.id}`,
      category: "health",
      color: "#123456",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    await db.insert(habitScheduleVersions).values({
      id: `schedule-${spec.id}`,
      userId: spec.id,
      habitId,
      version: 1,
      effectiveFrom: "2026-01-01",
      cadence: "daily",
      weekdays: [],
      timesPerDay: 1,
      timezone: TIMEZONE,
      anchorDate: "2026-01-01",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    await db.insert(habitLogs).values(
      Array.from({ length: spec.streak }, (_unused, offset) => ({
        id: `log-${spec.id}-${offset}`,
        userId: spec.id,
        habitId,
        date: dayKey(offset),
        status: 1,
        occurrence: 1,
        source: "manual" as const,
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      }))
    );
  }

  // u05 also checked in 45 days ago: active in the previous 30-day window, but
  // that day sits outside the last 30 complete local days, so consistency is unchanged.
  await db.insert(habitLogs).values({
    id: "log-u05-prev",
    userId: "u05",
    habitId: "habit-u05",
    date: "2026-05-01",
    status: 1,
    occurrence: 1,
    source: "manual",
    updatedAt: new Date("2026-05-01T00:00:00.000Z"),
  });

  // u03 has one restored historical day, which is never a valid check-in.
  await db.insert(restoreHistory).values({
    id: "restore-u03",
    userId: "u03",
    habitId: "habit-u03",
    date: "2026-01-15",
  });
  await db.insert(habitLogs).values({
    id: "log-u03-restored",
    userId: "u03",
    habitId: "habit-u03",
    date: "2026-01-15",
    status: 1,
    occurrence: 1,
    source: "manual",
    updatedAt: new Date("2026-01-15T00:00:00.000Z"),
  });

  // u05 uses a Sunday week start; totals are unchanged but the grouping is exercised.
  await db.insert(userPreferences).values({ userId: "u05", weekStartsOn: 0 });

  await db.insert(userAchievements).values([
    {
      id: "ach-u01-recent",
      userId: "u01",
      habitId: "habit-u01",
      achievementCode: "first-mark",
      habitNameSnapshot: "Habit u01",
      earnedDate: "2026-06-05",
      earnedAt: new Date("2026-06-05T10:00:00.000Z"),
      streakAtAward: 5,
    },
    {
      id: "ach-u01-old",
      userId: "u01",
      habitId: "habit-u01",
      achievementCode: "building-rhythm",
      habitNameSnapshot: "Habit u01",
      earnedDate: "2026-03-01",
      earnedAt: new Date("2026-03-01T10:00:00.000Z"),
      streakAtAward: 10,
    },
    {
      id: "ach-u02-old",
      userId: "u02",
      habitId: "habit-u02",
      achievementCode: "first-mark",
      habitNameSnapshot: "Habit u02",
      earnedDate: "2026-02-01",
      earnedAt: new Date("2026-02-01T10:00:00.000Z"),
      streakAtAward: 5,
    },
    {
      id: "ach-u08-recent",
      userId: "u08",
      habitId: "habit-u08",
      achievementCode: "rooted",
      habitNameSnapshot: "Habit u08",
      earnedDate: "2026-06-14",
      earnedAt: new Date("2026-06-14T10:00:00.000Z"),
      streakAtAward: 25,
    },
  ]);

  await db.insert(sessions).values([
    {
      id: "session-u01-a",
      token: "token-u01-a",
      userId: "u01",
      expiresAt: new Date("2026-07-01T00:00:00.000Z"),
      createdAt: new Date("2026-06-01T08:00:00.000Z"),
      updatedAt: new Date("2026-06-01T08:00:00.000Z"),
    },
    {
      id: "session-u01-b",
      token: "token-u01-b",
      userId: "u01",
      expiresAt: new Date("2026-07-01T00:00:00.000Z"),
      createdAt: new Date("2026-06-10T08:00:00.000Z"),
      updatedAt: new Date("2026-06-10T08:00:00.000Z"),
    },
    {
      id: "session-u09",
      token: "token-u09",
      userId: "u09",
      expiresAt: new Date("2026-07-01T00:00:00.000Z"),
      createdAt: new Date("2026-06-10T08:00:00.000Z"),
      updatedAt: new Date("2026-06-10T08:00:00.000Z"),
    },
  ]);

  await db.insert(userPerks).values([
    {
      id: "perk-u01-active",
      userId: "u01",
      perkKey: "advanced_insights",
      perkKind: "feature",
      reason: "Early supporter",
      grantedBy: owner,
      grantedAt: new Date("2026-06-01T10:00:00.000Z"),
      expiresAt: null,
    },
    {
      id: "perk-u01-revoked",
      userId: "u01",
      perkKey: "ai_features",
      perkKind: "feature",
      grantedBy: owner,
      grantedAt: new Date("2026-05-01T10:00:00.000Z"),
      revokedAt: new Date("2026-05-10T10:00:00.000Z"),
      revokedBy: owner,
      revokeReason: "Granted in error",
    },
    {
      id: "perk-u01-expired",
      userId: "u01",
      perkKey: "exclusive_themes",
      perkKind: "feature",
      grantedBy: owner,
      grantedAt: new Date("2026-03-01T10:00:00.000Z"),
      expiresAt: new Date("2026-03-31T10:00:00.000Z"),
    },
    {
      id: "perk-u08-premium",
      userId: "u08",
      perkKey: "premium_access",
      perkKind: "premium",
      reason: "Founding member",
      grantedBy: owner,
      grantedAt: new Date("2026-06-01T10:00:00.000Z"),
      expiresAt: null,
    },
  ]);

  await db.insert(resolveWallets).values([
    { userId: "u01", availableBalance: 25 },
    { userId: "u08", availableBalance: 10 },
  ]);

  // Eight ledger rows for u01 spread across 2026-06-01..2026-06-08 so the profile
  // activity feed has more than the fifteen items it keeps.
  await db.insert(resolveTransactions).values(
    Array.from({ length: 8 }, (_unused, index) => {
      const day = String(index + 1).padStart(2, "0");
      return {
        id: `tx-u01-${day}`,
        userId: "u01",
        kind: "earn" as const,
        amountResolve: 5,
        habitId: "habit-u01",
        habitDate: `2026-06-${day}`,
        timezone: TIMEZONE,
        idempotencyKey: `tx-u01-${day}`,
        createdAt: new Date(`2026-06-${day}T08:00:00.000Z`),
      };
    })
  );

  await db.insert(tasks).values({
    id: "task-u01",
    userId: "u01",
    title: "Ship the release",
    status: "completed",
    completedAt: new Date("2026-06-12T09:00:00.000Z"),
  });

  await db.insert(focusSessions).values({
    id: "focus-u12",
    userId: "u12",
    status: "completed",
    kind: "focus",
    startedAt: new Date("2026-06-13T10:00:00.000Z"),
    durationSeconds: 1500,
  });

  await db.insert(readingBooks).values({
    id: "book-u12",
    userId: "u12",
    title: "Deep Work",
    author: "Cal Newport",
    totalPages: 300,
  });
  await db.insert(readingSessions).values({
    id: "reading-u12",
    userId: "u12",
    bookId: "book-u12",
    date: "2026-06-13",
    startPage: 1,
    endPage: 21,
    pagesRead: 20,
    minutes: 20,
  });
}

async function allPages(query: OwnerUsersQuery, now: Date = NOW) {
  const first = await loadOwnerUsers({ ...query, page: "1" }, now);
  const rows = [...first.users];
  for (let page = 2; page <= first.pages; page += 1) {
    const next = await loadOwnerUsers({ ...query, page: String(page) }, now);
    rows.push(...next.users);
  }
  return { result: first, ids: rows.map((row) => row.userId), rows };
}

/** `loadOwnerConsoleProfile` reads the wall clock internally, so pin it. */
async function atFixedNow<T>(run: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  try {
    return await run();
  } finally {
    vi.useRealTimers();
  }
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve("drizzle") });
});

beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM user_preferences",
      "DELETE FROM habit_logs",
      "DELETE FROM habit_schedule_versions",
      "DELETE FROM habit_schedule_exceptions",
      "DELETE FROM habits",
      "DELETE FROM user_achievements",
      "DELETE FROM user_perks",
      "DELETE FROM owner_audit_log",
      "DELETE FROM restore_history",
      "DELETE FROM resolve_transactions",
      "DELETE FROM resolve_wallets",
      "DELETE FROM tasks",
      "DELETE FROM focus_sessions",
      "DELETE FROM reading_sessions",
      "DELETE FROM reading_books",
      "DELETE FROM sessions",
      "DELETE FROM users",
    ],
    "write"
  );
  vi.stubEnv("DAYMARK_OWNER_ID", owner);
  fixture.session.mockReset();
  authAs(owner);
});

afterEach(() => vi.unstubAllEnvs());

afterAll(() => {
  client.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("loadOwnerUsers", () => {
  it("keeps the full daily streak beyond three years for today and seven days ago", async () => {
    await seedFixture();
    const userId = "u10";
    const habitId = "habit-u10";
    const start = dayKey(1200);
    await db
      .update(habitScheduleVersions)
      .set({ effectiveFrom: start, anchorDate: start })
      .where(eq(habitScheduleVersions.habitId, habitId));
    // Today's log is already seeded. Insert the preceding 1,200 days in batches.
    for (let offset = 1; offset <= 1200; offset += 100) {
      await db.insert(habitLogs).values(
        Array.from({ length: 100 }, (_, i) => ({
          id: `long-${offset + i}`,
          userId,
          habitId,
          date: dayKey(offset + i),
          status: 1,
        }))
      );
    }
    const result = await loadOwnerUsers({ q: "Joseph" }, NOW);
    expect(result.users[0]).toMatchObject({ streak: 1201, streakSevenDaysAgo: 1194 });
  });

  it("breaks a seven-day run on a partially logged today and counts a fully logged day once", async () => {
    await seedFixture();
    const habitId = "habit-u01";
    await db
      .update(habitScheduleVersions)
      .set({ timesPerDay: 2 })
      .where(eq(habitScheduleVersions.habitId, habitId));
    const second = (offset: number) => secondOccurrence("u01", offset);
    await db.insert(habitLogs).values([1, 2, 3, 4, 5, 6, 7].map(second));

    const partial = await loadOwnerUsers({ q: "Amina" }, NOW);
    expect(partial.users[0]).toMatchObject({
      streak: 0,
      streakSevenDaysAgo: 1,
      completed30d: 14,
      planned30d: 60,
      lastActiveOn: dayKey(1),
    });
    expect(partial.counts.high_streak).toBe(0);

    await db.insert(habitLogs).values(second(0));
    const complete = await loadOwnerUsers({ q: "Amina" }, NOW);
    expect(complete.users[0]).toMatchObject({ streak: 8, streakSevenDaysAgo: 1 });
    expect(complete.counts.high_streak).toBe(1);
  });

  it("uses the schedule in force seven days ago and only active habits for both streaks", async () => {
    await seedFixture();
    const userId = "u05";
    const habitId = "habit-u05";
    await db.insert(habitScheduleVersions).values({
      userId,
      habitId,
      version: 2,
      effectiveFrom: dayKey(7),
      anchorDate: dayKey(7),
      cadence: "daily",
      timesPerDay: 2,
      timezone: TIMEZONE,
    });
    const second = (offset: number) => secondOccurrence(userId, offset);
    await db.insert(habitLogs).values([0, 1, 2, 3, 4, 5, 6].map(second));
    const directory = () => loadOwnerUsers({ q: "Eva" }, NOW);
    expect((await directory()).users[0]).toMatchObject({ streak: 7, streakSevenDaysAgo: 0 });
    await db.insert(habitLogs).values([
      second(7),
      { id: "older-12", userId, habitId, date: dayKey(12), status: 1 },
      { id: "older-13", userId, habitId, date: dayKey(13), status: 1 },
    ]);
    expect((await directory()).users[0]).toMatchObject({ streak: 14, streakSevenDaysAgo: 7 });
    expect((await loadOwnerOverview(NOW)).kpis.streaks).toEqual({ value: 4, weekAgo: 1, deltaCount: 3 });

    await db.update(habits).set({ isActive: false }).where(eq(habits.id, habitId));
    expect((await directory()).users[0]).toMatchObject({
      streak: 0,
      streakSevenDaysAgo: 0,
      activeLast30: true,
      consistency30d: null,
    });
  });

  it("ignores optional rest completions, skips, breaks and restored days without breaking a run", async () => {
    await seedFixture();
    const userId = "u01";
    const habitId = "habit-u01";
    // Monday today, Sunday optional, Saturday excused, Friday skipped, Thursday on break.
    await db
      .update(habitScheduleVersions)
      .set({ cadence: "weekly", weekdays: [1, 2, 3, 4, 5, 6] })
      .where(eq(habitScheduleVersions.habitId, habitId));
    await db.insert(habitScheduleExceptions).values({
      userId,
      habitId,
      startDate: dayKey(2),
      endDate: dayKey(2),
      kind: "skip",
    });
    await db.update(habitLogs).set({ isSkip: true }).where(eq(habitLogs.id, "log-u01-3"));
    await db.update(habitLogs).set({ plannedBreak: true }).where(eq(habitLogs.id, "log-u01-4"));
    await db.insert(restoreHistory).values({ userId, habitId, date: dayKey(5) });
    const result = await loadOwnerUsers({ q: "Amina" }, NOW);
    expect(result.users[0]).toMatchObject({ streak: 3, completed30d: 2, planned30d: 21 });
  });

  it("does not extend streaks through a restore baseline or an ineligible occurrence", async () => {
    await seedFixture();
    await db.insert(restoreBaseline).values({
      userId: "u01",
      habitId: "habit-u01",
      restoredDate: dayKey(2),
      restoredAt: new Date(dayKey(2)),
    });
    await db.update(habitLogs).set({ source: "import" }).where(eq(habitLogs.id, "log-u02-1"));
    const { rows } = await allPages({});
    expect(rows.find((row) => row.userId === "u01")).toMatchObject({ streak: 3, streakSevenDaysAgo: 0 });
    expect(rows.find((row) => row.userId === "u02")).toMatchObject({ streak: 1 });
  });

  it("separates 30 complete local days from active windows and gives an unlogged today grace", async () => {
    await seedFixture();
    // Just after midnight on June 16 in Kampala. May 17 is the first complete day.
    const midnight = new Date("2026-06-15T21:01:00Z");
    const habit = { userId: "u10", habitId: "habit-u10", status: 1 };
    await db.insert(habitLogs).values([
      { ...habit, id: "outside", date: "2026-05-16" },
      { ...habit, id: "inside", date: "2026-05-17" },
    ]);
    const result = await loadOwnerUsers({ q: "Joseph" }, midnight);
    expect(result.users[0]).toMatchObject({
      streak: 1,
      completed30d: 2,
      planned30d: 30,
      consistency30d: 2 / 30,
      activeLast30: true,
      activePrev30: true,
    });
  });

  it("lists newest first by default and paginates ten per page", async () => {
    await seedFixture();

    const first = await loadOwnerUsers({}, NOW);
    expect(first).toMatchObject({
      total: 12,
      allCount: 12,
      page: 1,
      pages: 2,
      pageSize: 10,
      filter: "all",
      sort: "newest",
      q: "",
    });
    expect(first.users).toHaveLength(10);
    expect(first.users.map((row) => row.userId)).toEqual([
      "u07",
      "u06",
      "u12",
      "u05",
      "u04",
      "u03",
      "u02",
      "u01",
      "u08",
      "u09",
    ]);

    const second = await loadOwnerUsers({ page: "2" }, NOW);
    expect(second.page).toBe(2);
    expect(second.pages).toBe(2);
    expect(second.users).toHaveLength(2);
    expect(second.users.map((row) => row.userId)).toEqual(["u10", "u11"]);

    const { ids } = await allPages({});
    expect(ids).toEqual([
      "u07",
      "u06",
      "u12",
      "u05",
      "u04",
      "u03",
      "u02",
      "u01",
      "u08",
      "u09",
      "u10",
      "u11",
    ]);
  });

  it("clamps out-of-range pages and falls back to defaults for invalid filter, sort and page", async () => {
    await seedFixture();

    const clamped = await loadOwnerUsers({ page: "99" }, NOW);
    expect(clamped.page).toBe(2);
    expect(clamped.users).toHaveLength(2);

    for (const page of ["0", "-3", "abc", "", "1.5"]) {
      const result = await loadOwnerUsers({ page }, NOW);
      expect(result.page, `page ${JSON.stringify(page)}`).toBe(1);
      expect(result.users).toHaveLength(10);
    }

    const fallback = await loadOwnerUsers(
      { filter: "bogus", sort: "bogus", page: "nope" },
      NOW
    );
    expect(fallback.filter).toBe("all");
    expect(fallback.sort).toBe("newest");
    expect(fallback.total).toBe(12);
    expect(fallback.page).toBe(1);

    // Repeated query params resolve to their first value.
    const arrayQuery = await loadOwnerUsers({ filter: ["active", "premium"] }, NOW);
    expect(arrayQuery.filter).toBe("active");
    expect(arrayQuery.total).toBe(8);
  });

  it("reports per-filter counts and filters rows for every filter", async () => {
    await seedFixture();

    const unfiltered = await loadOwnerUsers({}, NOW);
    expect(unfiltered.counts).toEqual({
      all: 12,
      active: 8,
      premium: 1,
      high_streak: 4,
      new: 3,
    });

    const active = await allPages({ filter: "active" });
    expect(active.result.total).toBe(8);
    expect(active.ids).toEqual(["u06", "u12", "u05", "u03", "u02", "u01", "u08", "u10"]);
    expect(active.rows.every((row) => row.activeLast30)).toBe(true);

    const premium = await allPages({ filter: "premium" });
    expect(premium.result.total).toBe(1);
    expect(premium.ids).toEqual(["u08"]);
    expect(premium.rows[0]?.hasPremium).toBe(true);
    expect(premium.rows[0]?.activePerks.map((perk) => perk.id)).toEqual(["perk-u08-premium"]);

    const highStreak = await allPages({ filter: "high_streak" });
    expect(highStreak.result.total).toBe(4);
    expect(highStreak.ids).toEqual(["u05", "u02", "u01", "u08"]);
    expect(highStreak.rows.every((row) => row.streak >= 7)).toBe(true);

    const fresh = await allPages({ filter: "new" });
    expect(fresh.result.total).toBe(3);
    expect(fresh.ids).toEqual(["u07", "u06", "u12"]);
    expect(fresh.rows.every((row) => row.status === "new")).toBe(true);

    // u09 signed in recently but has no valid check-in, so it is neither active nor inactive-by-status.
    const irene = (await allPages({ q: "Irene" })).rows[0];
    expect(irene?.status).toBe("active");
    expect(irene?.activeLast30).toBe(false);
    expect(irene?.totalLogins).toBe(1);
    expect(irene?.lastActiveOn).toBe("2026-06-10");
    expect(irene?.consistency30d).toBeNull();
  });

  it("sorts by name, streak, consistency with nulls last, and achievements", async () => {
    await seedFixture();

    expect((await allPages({ sort: "name" })).ids).toEqual([
      "u01",
      "u02",
      "u03",
      "u04",
      "u05",
      "u06",
      "u07",
      "u08",
      "u09",
      "u10",
      "u11",
      "u12",
    ]);

    expect((await allPages({ sort: "streak" })).ids).toEqual([
      "u05",
      "u08",
      "u01",
      "u02",
      "u12",
      "u03",
      "u06",
      "u10",
      "u04",
      "u07",
      "u09",
      "u11",
    ]);

    const byConsistency = await allPages({ sort: "consistency" });
    expect(byConsistency.ids).toEqual([
      "u05",
      "u08",
      "u01",
      "u02",
      "u12",
      "u03",
      "u06",
      "u10",
      "u04",
      "u07",
      "u09",
      "u11",
    ]);
    // Null consistency is last, never first.
    expect(byConsistency.rows.slice(8).every((row) => row.consistency30d === null)).toBe(true);
    expect(byConsistency.rows.slice(0, 8).every((row) => row.consistency30d !== null)).toBe(true);

    expect((await allPages({ sort: "achievements" })).ids).toEqual([
      "u01",
      "u02",
      "u08",
      "u03",
      "u04",
      "u05",
      "u06",
      "u07",
      "u09",
      "u10",
      "u11",
      "u12",
    ]);

    const byStreakRows = (await allPages({ sort: "streak" })).rows;
    expect(byStreakRows[0]).toMatchObject({
      userId: "u05",
      streak: 12,
      consistency30d: 11 / 30,
      completed30d: 11,
      planned30d: 30,
    });
  });

  it("searches name and email substrings and an exact numeric streak", async () => {
    await seedFixture();

    const byName = await loadOwnerUsers({ q: "amina" }, NOW);
    expect(byName.total).toBe(1);
    expect(byName.users.map((row) => row.userId)).toEqual(["u01"]);
    expect(byName.q).toBe("amina");

    const byEmail = await loadOwnerUsers({ q: "BRIAN@EXAMPLE" }, NOW);
    expect(byEmail.total).toBe(1);
    expect(byEmail.users.map((row) => row.userId)).toEqual(["u02"]);

    const byStreak = await loadOwnerUsers({ q: "7" }, NOW);
    expect(byStreak.total).toBe(1);
    expect(byStreak.users.map((row) => row.userId)).toEqual(["u02"]);
    expect(byStreak.users[0]?.streak).toBe(7);
    expect(byStreak.counts).toEqual({
      all: 1,
      active: 1,
      premium: 0,
      high_streak: 1,
      new: 0,
    });

    const nothing = await loadOwnerUsers({ q: "no-such-person" }, NOW);
    expect(nothing.total).toBe(0);
    expect(nothing.users).toEqual([]);
    expect(nothing.pages).toBe(1);
    expect(nothing.page).toBe(1);
    expect(nothing.allCount).toBe(12);
  });
});

describe("loadOwnerOverview", () => {
  it("derives every KPI from the same per-account summary as the directory", async () => {
    await seedFixture();

    const overview = await loadOwnerOverview(NOW);
    const directory = await loadOwnerUsers({}, NOW);

    expect(overview.generatedAt).toBe(NOW.toISOString());
    expect(overview.kpis.totalUsers.value).toBe(directory.allCount);
    expect(overview.kpis.totalUsers).toEqual({ value: 12, newLast30: 3, newPrev30: 1, delta: 2 });

    const rows = await allPages({});
    const activeLast30 = rows.rows.filter((row) => row.activeLast30).length;
    const activePrev30 = rows.rows.filter((row) => row.activePrev30).length;
    expect(overview.kpis.active30d.value).toBe(activeLast30);
    expect(overview.kpis.active30d).toEqual({ value: 8, previous: activePrev30, delta: 7 });
    expect(activePrev30).toBe(1);

    const highStreak = rows.rows.filter((row) => row.streak >= 7).length;
    const weekAgo = rows.rows.filter((row) => row.streakSevenDaysAgo >= 7).length;
    expect(highStreak).toBe(4);
    expect(weekAgo).toBe(0);
    expect(overview.kpis.streaks).toEqual({
      value: 4,
      weekAgo: 0,
      deltaCount: 4,
    });

    const achievements = rows.rows.reduce((sum, row) => sum + row.achievements, 0);
    const last30 = rows.rows.reduce((sum, row) => sum + row.achievementsLast30d, 0);
    expect(achievements).toBe(4);
    expect(last30).toBe(2);
    expect(overview.kpis.achievements).toEqual({ value: 4, last30: 2 });

    expect(overview.totals).toEqual({
      activeLast30: 8,
      premium: 1,
      highStreak: 4,
      newAccounts: 3,
    });

    expect(overview.definitions).toEqual(OWNER_KPI_DEFINITIONS);
    expect(Object.keys(overview.definitions)).toContain("growth");
  });

  it("builds a six-point cumulative growth series ending at the account count", async () => {
    await seedFixture();

    const overview = await loadOwnerOverview(NOW);

    expect(overview.growth).toHaveLength(6);
    expect(overview.growth).toEqual([
      { month: "2026-01", label: "Jan", added: 1, total: 5 },
      { month: "2026-02", label: "Feb", added: 1, total: 6 },
      { month: "2026-03", label: "Mar", added: 1, total: 7 },
      { month: "2026-04", label: "Apr", added: 1, total: 8 },
      { month: "2026-05", label: "May", added: 1, total: 9 },
      { month: "2026-06", label: "Jun", added: 3, total: 12 },
    ]);

    const totals = overview.growth.map((point) => point.total);
    for (let index = 1; index < totals.length; index += 1) {
      expect(totals[index]).toBeGreaterThanOrEqual(totals[index - 1] ?? 0);
    }
    expect(totals.at(-1)).toBe(12);

    const coveredMonths = new Set(overview.growth.map((point) => point.month));
    const createdInCoveredMonths = SEED_USERS.filter((user) =>
      coveredMonths.has(user.createdAt.slice(0, 7))
    ).length;
    const added = overview.growth.reduce((sum, point) => sum + point.added, 0);
    expect(added).toBe(createdInCoveredMonths);
    expect(added).toBe(8);
  });
});

describe("loadOwnerConsoleProfile", () => {
  it("derives missing wallets from the ledger without repairing projections or changing habit earnings", async () => {
    await seedFixture();
    const credit = {
      kind: "adjustment" as const,
      source: "owner_perk",
      amountResolve: 25,
      createdAt: NOW,
    };
    await db.insert(resolveTransactions).values([
      { ...credit, userId: "u04", idempotencyKey: "missing-credit" },
      { ...credit, userId: "u09", idempotencyKey: "zero-credit" },
      { userId: "u10", kind: "earn", amountResolve: 10, idempotencyKey: "earn" },
      { userId: "u10", kind: "reversal", amountResolve: -10, idempotencyKey: "reverse" },
      { userId: "u10", kind: "adjustment", amountResolve: 7, idempotencyKey: "adjust" },
    ]);
    await db.insert(resolveWallets).values({ userId: "u09", availableBalance: 0 });
    const before = await db.select().from(resolveWallets).orderBy(resolveWallets.userId);
    const rows = await loadConsoleUsers(NOW);
    expect(rows.find((row) => row.userId === "u04")?.resolveBalance).toBe(25);
    expect(rows.find((row) => row.userId === "u09")?.resolveBalance).toBe(0);
    expect(rows.find((row) => row.userId === "u10")?.resolveBalance).toBe(7);
    const profile = await atFixedNow(() => loadOwnerConsoleProfile(encodeAccountRef("u04")));
    expect(profile).toMatchObject({
      state: "ready",
      data: {
        resolveBalance: 25,
        rewards: { habitEarn: { grossEarned: 0, adjustments: 0, netEarned: 0 } },
      },
    });
    expect(await db.select().from(resolveWallets).orderBy(resolveWallets.userId)).toEqual(before);
  });

  it("scopes the profile summary to the requested account with the same directory metrics", async () => {
    await seedFixture();
    const directory = await loadOwnerUsers({ q: "Amina" }, NOW);
    expect(await loadConsoleUsers(NOW, "u01")).toEqual(directory.users);
    expect(await loadConsoleUsers(NOW, "does-not-exist")).toEqual([]);
    authAs(member);
    await expect(loadConsoleUsers(NOW, "u01")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("requires eligible occurrences for Active and shows one activity per valid habit-day", async () => {
    await seedFixture();
    const userId = "u10";
    const habitId = "habit-u10";
    await db
      .update(habitScheduleVersions)
      .set({ timesPerDay: 2 })
      .where(eq(habitScheduleVersions.habitId, habitId));
    const second = secondOccurrence(userId, 0);
    await db.insert(habitLogs).values({ ...second, source: "system" });
    const active = () => loadOwnerUsers({ q: "Joseph", filter: "active" }, NOW);
    const profile = () => atFixedNow(() => loadOwnerConsoleProfile(encodeAccountRef(userId)));
    expect((await active()).total).toBe(0);
    expect((await loadOwnerOverview(NOW)).kpis.active30d.value).toBe(7);
    expect(await profile()).toMatchObject({
      state: "ready",
      data: { streak: 0, activity: [], habits: [{ lastCheckInOn: null }] },
    });

    await db.update(habitLogs).set({ source: "timer" }).where(eq(habitLogs.id, second.id));
    expect((await active()).total).toBe(1);
    expect((await loadOwnerOverview(NOW)).kpis.active30d.value).toBe(8);
    expect(await profile()).toMatchObject({
      state: "ready",
      data: {
        streak: 1,
        activity: [{ kind: "checkin", date: TODAY }],
        habits: [{ streak: 1, lastCheckInOn: TODAY }],
      },
    });
  });

  it("only reports completed tasks and completed focus work in recent activity", async () => {
    await seedFixture();
    const userId = "u12";
    await db.insert(focusSessions).values([
      { userId, status: "cancelled", kind: "focus", startedAt: NOW },
      { userId, status: "completed", kind: "break", startedAt: NOW },
    ]);
    await db.insert(tasks).values({ userId, title: "Reopened", status: "pending", completedAt: NOW });
    const result = await atFixedNow(() => loadOwnerConsoleProfile(encodeAccountRef(userId)));
    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    const work = result.data.activity.filter((item) => item.kind === "task" || item.kind === "focus");
    expect(work).toMatchObject([{ kind: "focus", label: "25 min focus", date: dayKey(2) }]);
  });

  it("merges the latest 15 events without sampling a habit's check-ins in recent mode", async () => {
    await seedFixture();
    const ref = encodeAccountRef("u01");
    const result = await atFixedNow(() => loadOwnerConsoleProfile(ref, "recent"));
    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    const { activity } = result.data;
    expect(activity).toHaveLength(15);
    expect(activity.map((item) => `${item.kind}:${item.date}`)).toEqual([
      "checkin:2026-06-15",
      "checkin:2026-06-14",
      "checkin:2026-06-13",
      "task:2026-06-12",
      "checkin:2026-06-12",
      "checkin:2026-06-11",
      "checkin:2026-06-10",
      "checkin:2026-06-09",
      "resolve:2026-06-08",
      "checkin:2026-06-08",
      "resolve:2026-06-07",
      "resolve:2026-06-06",
      "achievement:2026-06-05",
      "resolve:2026-06-05",
      "resolve:2026-06-04",
    ]);
    expect(activity.filter((item) => item.kind === "checkin").every((item) => item.at === null)).toBe(true);
    expect(await db.select().from(ownerAuditLog)).toHaveLength(1);
  });

  it("allows one source to fill recent activity and breaks ties deterministically", async () => {
    await seedFixture();
    const userId = "u10";
    await db.insert(tasks).values(
      Array.from({ length: 16 }, (_, index) => ({
        id: `task-${String(index).padStart(2, "0")}`,
        userId,
        title: `Task ${index}`,
        status: "completed" as const,
        completedAt: NOW,
      }))
    );
    const result = await atFixedNow(() => loadOwnerConsoleProfile(encodeAccountRef(userId), "recent"));
    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    expect(result.data.activity.map((item) => item.label)).toEqual(
      Array.from({ length: 15 }, (_, index) => `Task ${15 - index}`)
    );
  });

  it("reports actual sub-minute focus durations without rounding zero up to a minute", async () => {
    await seedFixture();
    const userId = "u04";
    await db.insert(focusSessions).values([
      { userId, status: "completed", startedAt: NOW, durationSeconds: 0 },
      { userId, status: "completed", startedAt: new Date(NOW.getTime() - 60000), durationSeconds: 42 },
      { userId, status: "running", startedAt: NOW, durationSeconds: 120 },
    ]);
    const result = await atFixedNow(() => loadOwnerConsoleProfile(encodeAccountRef(userId), "recent"));
    expect(result).toMatchObject({
      state: "ready",
      data: { activity: [{ label: "0 sec focus" }, { label: "42 sec focus" }] },
    });
  });

  it("loads a ready profile with habits, a capped newest-first activity feed and full perk history", async () => {
    await seedFixture();
    const ref = encodeAccountRef("u01");

    const result = await atFixedNow(() => loadOwnerConsoleProfile(ref));
    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    const profile = result.data;

    expect(profile.userId).toBe("u01");
    expect(profile.email).toBe("amina@example.test");
    expect(profile.timezone).toBe(TIMEZONE);
    expect(profile.status).toBe("active");
    expect(profile.streak).toBe(8);
    expect(profile.consistency30d).toBe(7 / 30);
    expect(profile.completed30d).toBe(7);
    expect(profile.planned30d).toBe(30);
    expect(profile.resolveBalance).toBe(25);
    expect(profile.totalLogins).toBe(2);
    expect(profile.lastActiveOn).toBe(TODAY);

    expect(profile.habits).toEqual([
      {
        habitId: "habit-u01",
        name: "Habit u01",
        isActive: true,
        streak: 8,
        completed30d: 7,
        planned30d: 30,
        consistency30d: 7 / 30,
        lastCheckInOn: TODAY,
      },
    ]);

    // Revoked and expired grants stay in the history; only the live grant is active.
    expect(profile.perks.map((perk) => [perk.id, perk.state])).toEqual([
      ["perk-u01-active", "active"],
      ["perk-u01-revoked", "revoked"],
      ["perk-u01-expired", "expired"],
    ]);
    expect(profile.activePerks.map((perk) => perk.id)).toEqual(["perk-u01-active"]);

    // Five newest check-ins, one task, two achievements and eight ledger rows: sixteen
    // candidates, trimmed to the fifteen newest.
    expect(profile.activity).toHaveLength(15);
    expect(profile.activity[0]).toEqual({
      kind: "checkin",
      label: "Habit u01",
      detail: "Valid check-in",
      date: "2026-06-15",
      at: null,
    });
    expect(profile.activity[3]).toEqual({
      kind: "task",
      label: "Ship the release",
      detail: "Task completed",
      date: "2026-06-12",
      at: "2026-06-12T09:00:00.000Z",
    });
    expect(profile.activity[9]).toEqual({
      kind: "achievement",
      label: "First Mark",
      detail: "Achievement earned",
      date: "2026-06-05",
      at: "2026-06-05T10:00:00.000Z",
    });
    expect(profile.activity[14]).toEqual({
      kind: "resolve",
      label: "Habit completed",
      detail: "+5 RESOLVE",
      date: "2026-06-01",
      at: "2026-06-01T08:00:00.000Z",
    });
    for (let index = 1; index < profile.activity.length; index += 1) {
      const previous = profile.activity[index - 1]?.date ?? "";
      const current = profile.activity[index]?.date ?? "";
      expect(previous.localeCompare(current)).toBeGreaterThanOrEqual(0);
    }
    expect(
      profile.activity.some((item) => item.kind === "achievement" && item.date === "2026-03-01")
    ).toBe(false);
  });

  it("returns missing for an unknown account or an invalid account ref", async () => {
    await seedFixture();

    await atFixedNow(async () => {
      expect(await loadOwnerConsoleProfile(encodeAccountRef("does-not-exist"))).toEqual({
        state: "missing",
      });
      expect(await loadOwnerConsoleProfile("not-a-ref")).toEqual({ state: "missing" });
    });

    expect(await db.select().from(ownerAuditLog)).toHaveLength(0);
  });
});

describe("owner audit logging", () => {
  it("does not return a profile when recording the read fails", async () => {
    await seedFixture();
    const error = new Error("Audit write failed");
    const audit = vi.spyOn(ownerAudit, "recordOwnerAudit").mockRejectedValueOnce(error);
    try {
      await expect(atFixedNow(() => loadOwnerConsoleProfile(encodeAccountRef("u01"), "recent")))
        .rejects.toBe(error);
      expect(audit).toHaveBeenCalledTimes(1);
      expect(await db.select().from(ownerAuditLog)).toHaveLength(0);
    } finally {
      audit.mockRestore();
    }
  });

  it("records exactly one account_viewed per successful profile read, including repeat reads", async () => {
    expectTypeOf(loadOwnerConsoleProfile).parameters.toEqualTypeOf<[string, "recent"?]>();
    await seedFixture();
    const ref = encodeAccountRef("u01");

    await atFixedNow(async () => {
      expect((await loadOwnerConsoleProfile(ref)).state).toBe("ready");

      const entries = await ownerAudit.listOwnerAudit({ limit: 10 });
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: "account_viewed",
        actorId: owner,
        actorName: "Kevin Lubega",
        targetUserId: "u01",
        targetName: "Amina Nakato",
        metadata: { accountRef: ref },
      });

      const rows = await db.select().from(ownerAuditLog);
      expect(rows).toHaveLength(1);

      expect((await loadOwnerConsoleProfile(ref)).state).toBe("ready");
      expect(await db.select().from(ownerAuditLog)).toHaveLength(2);
      const repeated = await ownerAudit.listOwnerAudit({ limit: 10 });
      expect(repeated).toHaveLength(2);
      for (const entry of repeated) {
        expect(entry).toMatchObject({
          action: "account_viewed",
          actorId: owner,
          targetUserId: "u01",
          metadata: { accountRef: ref },
        });
      }
    });
  });
});

describe("owner-only access", () => {
  it("rejects unauthenticated and non-owner sessions for every console loader", async () => {
    await seedFixture();
    const ref = encodeAccountRef("u01");
    const loaders = [
      () => loadOwnerOverview(NOW),
      () => loadOwnerUsers({}, NOW),
      () => loadOwnerConsoleProfile(ref),
      () => loadOwnerConsoleProfile(ref, "recent"),
    ];

    authAs(null);
    for (const load of loaders) {
      await expect(load()).rejects.toBeInstanceOf(UnauthorizedError);
    }

    authAs(member);
    for (const load of loaders) {
      await expect(load()).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await db.select().from(ownerAuditLog)).toHaveLength(0);

    authAs(owner);
    expect((await loadOwnerOverview(NOW)).kpis.totalUsers.value).toBe(12);
    expect((await loadOwnerUsers({}, NOW)).allCount).toBe(12);
    await atFixedNow(async () => {
      expect((await loadOwnerConsoleProfile(ref)).state).toBe("ready");
    });
  });
});
