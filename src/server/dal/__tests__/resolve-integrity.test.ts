import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-resolve-integrity-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import type { ResolveSummaryEntry } from "@/domain/types";
import {
  ensureDefaultRuleVersion,
  findActiveRule,
  resolveRepository,
} from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, users } from "@/server/db";

const RULE_LAUNCH = "2026-12-01";

const schedule = () => ({
  cadence: "daily" as const,
  weekdays: [] as number[],
  timesPerDay: 1,
  dayStartMinute: 0,
  effectiveFrom: RULE_LAUNCH,
  anchorDate: RULE_LAUNCH,
  timezone: "UTC",
});

async function createUser(id: string, timezone = "UTC") {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone })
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
    schedule: schedule(),
  } as Parameters<typeof workspaceRepository.createHabit>[1]);
}

async function writeLog(userId: string, habitId: string, date: string, status: 0 | 0.5 | 1) {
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

function summaryOf(
  resolve: ResolveSummaryEntry[],
  habitId: string,
  habitDate: string
): ResolveSummaryEntry | undefined {
  return resolve.find((entry) => entry.habitId === habitId && entry.habitDate === habitDate);
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("RESOLVE rule and launch-date integrity", () => {
  it("seeds the default rule from RESOLVE_LAUNCH_DATE and enforces before_launch consistently", async () => {
    const previousLaunchDate = process.env.RESOLVE_LAUNCH_DATE;
    const previousLaunchAt = process.env.RESOLVE_LAUNCH_AT;
    process.env.RESOLVE_LAUNCH_DATE = RULE_LAUNCH;
    delete process.env.RESOLVE_LAUNCH_AT;
    try {
      await ensureDefaultRuleVersion();
      await ensureDefaultRuleVersion();

      const versions = await resolveRepository.listRuleVersions();
      expect(versions).toHaveLength(1);
      expect(versions[0]).toMatchObject({
        version: 1,
        pointsPerQualifyingDay: 10,
        effectiveFromDate: RULE_LAUNCH,
        isActive: true,
      });

      expect(await findActiveRule(db, "2026-11-30")).toBeNull();
      expect(await findActiveRule(db, RULE_LAUNCH)).toMatchObject({
        version: 1,
        effectiveFromDate: RULE_LAUNCH,
      });
    } finally {
      if (previousLaunchDate === undefined) delete process.env.RESOLVE_LAUNCH_DATE;
      else process.env.RESOLVE_LAUNCH_DATE = previousLaunchDate;
      if (previousLaunchAt === undefined) delete process.env.RESOLVE_LAUNCH_AT;
      else process.env.RESOLVE_LAUNCH_AT = previousLaunchAt;
    }
  });

  it("ensures no new rule version seeded when RESOLVE_LAUNCH_DATE unavailable, and findActiveRule returns null", async () => {
    const previousLaunchDate = process.env.RESOLVE_LAUNCH_DATE;
    const previousLaunchAt = process.env.RESOLVE_LAUNCH_AT;
    try {
      delete process.env.RESOLVE_LAUNCH_DATE;
      delete process.env.RESOLVE_LAUNCH_AT;
      const versionsBefore = await resolveRepository.listRuleVersions();
      await ensureDefaultRuleVersion();
      const versionsAfter = await resolveRepository.listRuleVersions();
      expect(versionsAfter).toHaveLength(versionsBefore.length);
      expect(await findActiveRule(db, "2026-06-15")).toBeNull();
    } finally {
      if (previousLaunchDate === undefined) delete process.env.RESOLVE_LAUNCH_DATE;
      else process.env.RESOLVE_LAUNCH_DATE = previousLaunchDate;
      if (previousLaunchAt === undefined) delete process.env.RESOLVE_LAUNCH_AT;
      else process.env.RESOLVE_LAUNCH_AT = previousLaunchAt;
    }
  });

  it("prevents duplicate rewards when the account timezone changes after an award", async () => {
    const user = "integrity-timezone-user";
    await createUser(user, "UTC");
    const habit = await createHabit(user, "Timezone habit");
    const date = "2026-12-02";

    await writeLog(user, habit.id, date, 1);
    const [awardBefore] = await resolveRepository.listCompletionAwards(user);
    expect(awardBefore).toMatchObject({
      habitDate: date,
      timezone: "UTC",
      state: "awarded",
    });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });

    await workspaceRepository.updateProfile(user, { timezone: "Pacific/Kiritimati" });

    // Replaying the same local date after the timezone change must not duplicate
    // the award or rewrite its original local date/timezone.
    const replay = await writeLog(user, habit.id, date, 1);
    expect(summaryOf(replay.resolve, habit.id, date)).toMatchObject({
      outcome: "already_rewarded",
      amount: 0,
    });
    const awards = await resolveRepository.listCompletionAwards(user);
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({
      id: awardBefore!.id,
      habitDate: date,
      timezone: "UTC",
      state: "awarded",
      earnSequence: 1,
    });
    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({ habitDate: date, timezone: "UTC" });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
  });
});
