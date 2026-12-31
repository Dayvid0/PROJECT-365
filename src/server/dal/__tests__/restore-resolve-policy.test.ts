import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-restore-resolve-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import { workspaceBackupSchema } from "@/domain/backup";
import type { HabitLog } from "@/domain/types";
import { ValidationError } from "@/server/dal/errors";
import { resolveRepository } from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import {
  db,
  habitLogs,
  habits,
  libsqlClient,
  resolveRuleVersions,
  users,
} from "@/server/db";

const RULE_LAUNCH = "2026-12-01";

const schedule = (overrides: Record<string, unknown> = {}) => ({
  cadence: "daily" as const,
  weekdays: [] as number[],
  timesPerDay: 1,
  dayStartMinute: 0,
  effectiveFrom: RULE_LAUNCH,
  anchorDate: RULE_LAUNCH,
  timezone: "UTC",
  ...overrides,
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

async function writeLog(
  userId: string,
  habitId: string,
  date: string,
  status: 0 | 0.5 | 1,
  source: HabitLog["source"] = "manual"
) {
  return workspaceRepository.upsertLogs(userId, [
    {
      habitId,
      date,
      occurrence: 1,
      status,
      source,
      updatedAt: new Date().toISOString(),
    },
  ]);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function resolveSnapshot(userId: string) {
  return clone({
    wallet: await resolveRepository.getWallet(userId),
    transactions: await resolveRepository.listTransactions(userId),
    awards: await resolveRepository.listCompletionAwards(userId),
  });
}

async function workspaceSnapshot(userId: string) {
  const [habitRows, logRows] = await Promise.all([
    db.select().from(habits).where(eq(habits.userId, userId)),
    db.select().from(habitLogs).where(eq(habitLogs.userId, userId)),
  ]);
  const nameById = new Map(habitRows.map((row) => [row.id, row.name]));
  return {
    habits: habitRows
      .map((row) => ({ name: row.name, isActive: row.isActive }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    logs: logRows
      .map((row) => ({
        habitName: nameById.get(row.habitId) ?? null,
        date: row.date,
        status: row.status,
        occurrence: row.occurrence,
        source: row.source,
      }))
      .sort((a, b) =>
        `${a.habitName}|${a.date}|${a.occurrence}`.localeCompare(
          `${b.habitName}|${b.date}|${b.occurrence}`
        )
      ),
  };
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(resolveRuleVersions).values({
    version: 1,
    pointsPerQualifyingDay: 10,
    effectiveFromDate: RULE_LAUNCH,
    isActive: true,
  });
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("restoreWorkspace RESOLVE policy", () => {
  it("preserves wallet, ledger and award rows and creates no awards for restored eligible logs", async () => {
    const user = "restore-policy-preserve";
    await createUser(user);
    const habit = await createHabit(user, "Awarded habit");
    const date = "2026-12-02";
    await writeLog(user, habit.id, date, 1);

    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
    const beforeResolve = await resolveSnapshot(user);
    expect(beforeResolve.transactions).toHaveLength(1);
    expect(beforeResolve.awards).toHaveLength(1);

    // Restore a backup that has the habit but none of the existing logs.
    const backup = await workspaceRepository.getWorkspaceBackup(user);
    const restoreBackup = clone(backup);
    restoreBackup.logs = [];

    await workspaceRepository.restoreWorkspace(
      user,
      workspaceBackupSchema.parse(restoreBackup)
    );

    // RESOLVE ledger/wallet/awards are preserved byte-for-byte.
    expect(await resolveSnapshot(user)).toEqual(beforeResolve);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });

    // Habit ids were remapped, so preserved award rows dangle by design.
    const restoredHabits = await db.select().from(habits).where(eq(habits.userId, user));
    expect(restoredHabits).toHaveLength(1);
    expect(restoredHabits[0]?.id).not.toBe(habit.id);
    expect(beforeResolve.awards[0]?.habitId).toBe(habit.id);
    expect(await db.select().from(habitLogs).where(eq(habitLogs.userId, user))).toHaveLength(0);
  });

  it("is idempotent across repeated restores and never adds awards from restored logs", async () => {
    const user = "restore-policy-idempotent";
    await createUser(user);
    const habit = await createHabit(user, "Idempotent habit");
    const date = "2026-12-03";
    await writeLog(user, habit.id, date, 1);

    const backup = await workspaceRepository.getWorkspaceBackup(user);
    const parsedBackup = workspaceBackupSchema.parse(clone(backup));
    const beforeResolve = await resolveSnapshot(user);
    expect(beforeResolve.awards).toHaveLength(1);
    expect(beforeResolve.transactions).toHaveLength(1);

    await workspaceRepository.restoreWorkspace(user, parsedBackup);
    const firstWorkspace = await workspaceSnapshot(user);
    const firstResolve = await resolveSnapshot(user);
    expect(firstResolve).toEqual(beforeResolve);
    expect(firstWorkspace.logs).toHaveLength(1);
    expect(firstWorkspace.logs[0]).toMatchObject({
      habitName: "Idempotent habit",
      date,
      status: 1,
      source: "manual",
    });

    await workspaceRepository.restoreWorkspace(user, parsedBackup);
    expect(await workspaceSnapshot(user)).toEqual(firstWorkspace);
    expect(await resolveSnapshot(user)).toEqual(firstResolve);
    expect(await resolveRepository.listCompletionAwards(user)).toHaveLength(1);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(1);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
  });

  it("rejects an invalid backup and leaves workspace and RESOLVE data unchanged", async () => {
    const user = "restore-policy-invalid";
    await createUser(user);
    const habit = await createHabit(user, "Invalid backup habit");
    await writeLog(user, habit.id, "2026-12-04", 1);

    const beforeWorkspace = await workspaceSnapshot(user);
    const beforeResolve = await resolveSnapshot(user);

    const backup = await workspaceRepository.getWorkspaceBackup(user);
    const invalid = clone(backup);
    invalid.logs = [
      {
        ...invalid.logs[0]!,
        habitId: "unknown-habit-id",
      },
    ];

    await expect(
      workspaceRepository.restoreWorkspace(user, workspaceBackupSchema.parse(invalid))
    ).rejects.toThrow(ValidationError);

    expect(await workspaceSnapshot(user)).toEqual(beforeWorkspace);
    expect(await resolveSnapshot(user)).toEqual(beforeResolve);
  });

  it("creates no awards when restoring a backup whose logs contain eligible-source completions", async () => {
    const donor = "restore-policy-donor";
    const target = "restore-policy-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Donor eligible habit");
    await writeLog(donor, donorHabit.id, "2026-12-05", 1, "manual");
    expect(await resolveRepository.listCompletionAwards(donor)).toHaveLength(1);

    const backup = await workspaceRepository.getWorkspaceBackup(donor);
    expect(backup.logs).toHaveLength(1);
    expect(backup.logs[0]?.source).toBe("manual");

    await workspaceRepository.restoreWorkspace(target, workspaceBackupSchema.parse(clone(backup)));

    const restoredLogs = await db.select().from(habitLogs).where(eq(habitLogs.userId, target));
    expect(restoredLogs).toHaveLength(1);
    expect(restoredLogs[0]).toMatchObject({ status: 1, source: "manual" });
    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(0);
    expect(await resolveRepository.getWallet(target)).toBeNull();
    expect(await resolveRepository.verifyWalletProjection(target)).toEqual({
      consistent: true,
      discrepancies: [],
    });
  });
});
