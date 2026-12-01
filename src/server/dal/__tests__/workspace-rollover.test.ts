import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({ cleanUp: async () => {} }));

vi.mock("@/server/db", async () => {
  const { mkdtemp, readdir, readFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createDbConnection } = await import("@/server/db/client");
  const directory = await mkdtemp(join(tmpdir(), "daymark-rollover-"));
  const connection = createDbConnection({ url: `file:${join(directory, "test.db")}` });
  testState.cleanUp = async () => {
    connection.client.close();
    await rm(directory, { recursive: true });
  };

  for (const migration of (await readdir("drizzle")).filter((file) => file.endsWith(".sql")).sort()) {
    const sql = await readFile(join("drizzle", migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      // The test uses local SQLite, which does not support Turso's ALTER COLUMN.
      if (statement.trim() && !statement.includes("ALTER COLUMN")) await connection.client.execute(statement);
    }
  }
  await connection.enableForeignKeys();
  return { db: connection.db };
});

import { scheduledOpportunitiesForRange } from "@/domain/schedule";
import { db } from "@/server/db";
import { habits, habitScheduleVersions, users } from "@/server/db/schema";
import { workspaceRepository } from "../workspace-repository";

const account = "rollover-account";
const active = "active-interval";
const archived = "archived-interval";

describe("December schedule rollover", () => {
  beforeAll(async () => {
    await db.insert(users).values({
      id: account,
      name: "Kampala tester",
      email: "rollover@example.test",
      timezone: "Africa/Kampala",
    });
    for (const [id, isActive] of [[active, true], [archived, false]] as const) {
      await db.insert(habits).values({ id, userId: account, name: id, isActive, category: "learning", color: "#8bc34a" });
      await db.insert(habitScheduleVersions).values({
        id: `${id}-original`,
        userId: account,
        habitId: id,
        version: 1,
        cadence: "interval",
        intervalDays: 3,
        timezone: "Africa/Kampala",
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-11-30",
        anchorDate: "2026-01-01",
      });
    }
  });

  afterAll(async () => {
    vi.useRealTimers();
    await testState.cleanUp();
  });

  it("refreshes a stale December snapshot and gives concurrent readers the same unshifted schedule", async () => {
    vi.setSystemTime(new Date("2026-11-30T20:59:59Z"));
    const november = await workspaceRepository.getSnapshot(account, "2026-11");
    const prior = await workspaceRepository.getSnapshot(account, "2026-12");
    expect(prior.scheduledOpportunities?.[active] ?? 0).toBe(0);

    // Already December in the account timezone, even though the server's UTC date is November.
    vi.setSystemTime(new Date("2026-11-30T21:00:00Z"));
    const [snapshot, bootstrap, analytics, opportunities] = await Promise.all([
      workspaceRepository.getSnapshot(account, "2026-12"),
      workspaceRepository.getBootstrap(account),
      workspaceRepository.getAnalyticsRange(account, 2),
      workspaceRepository.getScheduledOpportunities(account, "2026-11-29", "2026-12-08"),
    ]);

    expect(bootstrap.schedules.filter(({ habitId }) => habitId === active)).toMatchObject([
      { version: 1, effectiveFrom: "2026-01-01", effectiveTo: "2026-11-30", anchorDate: "2026-01-01" },
      { version: 2, effectiveFrom: "2026-12-01", effectiveTo: null, anchorDate: "2026-01-01" },
    ]);
    expect(bootstrap.schedules.filter(({ habitId }) => habitId === archived)).toHaveLength(1);
    expect(analytics.months).toEqual(["2026-11", "2026-12"]);
    expect(analytics.schedules).toEqual(bootstrap.schedules);
    expect(scheduledOpportunitiesForRange(analytics.schedules, [], "2026-12-01", "2026-12-08")
      .map(({ date }) => date)).toEqual(["2026-12-03", "2026-12-06"]);
    expect(opportunities.filter(({ habitId }) => habitId === active).map(({ date }) => date))
      .toEqual(["2026-11-30", "2026-12-03", "2026-12-06"]);
    expect(snapshot.scheduledOpportunities).toEqual({ [active]: 10 });
    expect(await workspaceRepository.getSnapshot(account, "2026-11")).toEqual(november);
    expect((await workspaceRepository.getBootstrap(account)).schedules).toEqual(bootstrap.schedules);
  });
});
