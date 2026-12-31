import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-restore-provenance-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import { workspaceBackupSchema } from "@/domain/backup";
import type { HabitLog, ResolveSummaryEntry } from "@/domain/types";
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
  source: HabitLog["source"] = "manual",
  note?: string
) {
  return workspaceRepository.upsertLogs(userId, [
    {
      habitId,
      date,
      occurrence: 1,
      status,
      source,
      ...(note !== undefined ? { note } : {}),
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

async function restoredHabit(userId: string, name?: string) {
  const rows = await db.select().from(habits).where(eq(habits.userId, userId));
  const match = name ? rows.find((row) => row.name === name) : rows[0];
  if (!match) throw new Error("Restored habit not found.");
  return match;
}

function summaryOf(
  resolve: ResolveSummaryEntry[],
  habitId: string,
  habitDate: string
): ResolveSummaryEntry | undefined {
  return resolve.find((entry) => entry.habitId === habitId && entry.habitDate === habitDate);
}

async function restoreInto(userId: string, backup: unknown) {
  await workspaceRepository.restoreWorkspace(userId, workspaceBackupSchema.parse(backup));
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

describe("restoreWorkspace RESOLVE restore provenance", () => {
  it("creates no new Resolve when restoring a completed historical habit", async () => {
    const donor = "restore-prov-donor";
    const target = "restore-prov-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Historical complete");
    const date = "2026-12-02";
    await writeLog(donor, donorHabit.id, date, 1, "manual");
    expect(await resolveRepository.listCompletionAwards(donor)).toHaveLength(1);

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    expect(backup.logs).toHaveLength(1);
    expect(backup.logs[0]).toMatchObject({ status: 1, source: "manual" });

    const before = await resolveSnapshot(target);
    await restoreInto(target, backup);

    const restoredLogs = await db.select().from(habitLogs).where(eq(habitLogs.userId, target));
    expect(restoredLogs).toHaveLength(1);
    expect(await resolveSnapshot(target)).toEqual(before);
    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(0);
    expect(await resolveRepository.getWallet(target)).toBeNull();
  });

  it("creates no Resolve when editing a restored completed record", async () => {
    const donor = "restore-prov-edit-donor";
    const target = "restore-prov-edit-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Edited restored");
    const date = "2026-12-03";
    await writeLog(donor, donorHabit.id, date, 1, "timer");

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    await restoreInto(target, backup);
    const habit = await restoredHabit(target, "Edited restored");

    const before = await resolveSnapshot(target);
    const edited = await writeLog(target, habit.id, date, 1, "manual", "edited note");
    expect(summaryOf(edited.resolve, habit.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });
    expect(await resolveSnapshot(target)).toEqual(before);
    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(0);
  });

  it("creates no Resolve when editing a restored partial record to complete", async () => {
    const donor = "restore-prov-partial-donor";
    const target = "restore-prov-partial-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Partial restored");
    const date = "2026-12-04";
    await writeLog(donor, donorHabit.id, date, 0.5, "manual");
    expect(await resolveRepository.listCompletionAwards(donor)).toHaveLength(0);

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    await restoreInto(target, backup);
    const habit = await restoredHabit(target, "Partial restored");

    const before = await resolveSnapshot(target);
    const completed = await writeLog(target, habit.id, date, 1, "manual");
    expect(summaryOf(completed.resolve, habit.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });
    expect(await resolveSnapshot(target)).toEqual(before);
    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(0);
  });

  it("creates no Resolve when a restored log is re-sourced to manual", async () => {
    const donor = "restore-prov-resource-donor";
    const target = "restore-prov-resource-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Re-sourced restored");
    const date = "2026-12-05";
    await writeLog(donor, donorHabit.id, date, 1, "import");
    expect(await resolveRepository.listCompletionAwards(donor)).toHaveLength(0);

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    expect(backup.logs[0]).toMatchObject({ source: "import" });
    await restoreInto(target, backup);
    const habit = await restoredHabit(target, "Re-sourced restored");

    const before = await resolveSnapshot(target);
    const resourced = await writeLog(target, habit.id, date, 1, "manual");
    expect(summaryOf(resourced.resolve, habit.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });
    expect(await resolveSnapshot(target)).toEqual(before);
    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(0);
  });

  it("blocks delete and recreate of a restored log from bypassing provenance", async () => {
    const donor = "restore-prov-recreate-donor";
    const target = "restore-prov-recreate-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Recreated restored");
    const date = "2026-12-06";
    await writeLog(donor, donorHabit.id, date, 1, "manual");

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    await restoreInto(target, backup);
    const habit = await restoredHabit(target, "Recreated restored");

    const before = await resolveSnapshot(target);
    const deleted = await workspaceRepository.deleteLog(target, {
      habitId: habit.id,
      date,
      occurrence: 1,
    });
    expect(deleted).toEqual([]);
    const recreated = await writeLog(target, habit.id, date, 1, "manual");
    expect(summaryOf(recreated.resolve, habit.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });
    expect(await resolveSnapshot(target)).toEqual(before);
    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(0);
  });

  it("stays idempotent across repeated restores of the same backup", async () => {
    const donor = "restore-prov-repeat-donor";
    const target = "restore-prov-repeat-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Repeated restore");
    const date = "2026-12-07";
    await writeLog(donor, donorHabit.id, date, 1, "manual");

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    const before = await resolveSnapshot(target);

    await restoreInto(target, backup);
    const first = await resolveSnapshot(target);
    expect(first).toEqual(before);
    expect(await db.select().from(habitLogs).where(eq(habitLogs.userId, target))).toHaveLength(1);

    await restoreInto(target, backup);
    expect(await resolveSnapshot(target)).toEqual(first);
    expect(await db.select().from(habitLogs).where(eq(habitLogs.userId, target))).toHaveLength(1);

    const habit = await restoredHabit(target, "Repeated restore");
    const edited = await writeLog(target, habit.id, date, 1, "manual");
    expect(summaryOf(edited.resolve, habit.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });
    expect(await resolveSnapshot(target)).toEqual(first);
  });

  it("awards normally for new post-restoration activity", async () => {
    const donor = "restore-prov-new-donor";
    const target = "restore-prov-new-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Historical baseline");
    const historicalDate = "2026-12-02";
    await writeLog(donor, donorHabit.id, historicalDate, 1, "manual");

    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));
    await restoreInto(target, backup);
    const restored = await restoredHabit(target, "Historical baseline");

    // New date on the restored habit earns normally.
    const newDate = "2026-12-08";
    const earned = await writeLog(target, restored.id, newDate, 1, "manual");
    expect(summaryOf(earned.resolve, restored.id, newDate)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });

    // A brand-new habit on the historical date is new activity (keys are per
    // habit + date), so it earns normally too.
    const freshHabit = await createHabit(target, "New post-restore habit");
    const fresh = await writeLog(target, freshHabit.id, historicalDate, 1, "manual");
    expect(summaryOf(fresh.resolve, freshHabit.id, historicalDate)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });

    expect(await resolveRepository.listCompletionAwards(target)).toHaveLength(2);
    expect(await resolveRepository.listTransactions(target)).toHaveLength(2);
    expect(await resolveRepository.getWallet(target)).toMatchObject({
      availableBalance: 20,
      lifetimeEarned: 20,
    });
  });

  it("preserves previously earned Resolve and ledger transactions across restore and edits", async () => {
    const user = "restore-prov-preserve";
    await createUser(user);
    const habit = await createHabit(user, "Previously earned");
    const date = "2026-12-02";
    await writeLog(user, habit.id, date, 1, "manual");
    const before = await resolveSnapshot(user);
    expect(before.awards).toHaveLength(1);
    expect(before.transactions).toHaveLength(1);
    expect(before.wallet).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });

    const backup = clone(await workspaceRepository.getWorkspaceBackup(user));
    await restoreInto(user, backup);
    expect(await resolveSnapshot(user)).toEqual(before);

    const restored = await restoredHabit(user, "Previously earned");
    expect(restored.id).not.toBe(habit.id);
    const edited = await writeLog(user, restored.id, date, 0.5, "manual");
    expect(edited.resolve.some((entry) => entry.outcome === "reversed")).toBe(false);
    expect(await resolveSnapshot(user)).toEqual(before);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(1);
    expect(await resolveRepository.listCompletionAwards(user)).toHaveLength(1);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
  });

  it("applies the same policy to legacy backups without provenance fields", async () => {
    const donor = "restore-prov-legacy-donor";
    const target = "restore-prov-legacy-target";
    await createUser(donor);
    await createUser(target);
    const donorHabit = await createHabit(donor, "Legacy historical");
    const date = "2026-12-02";
    await writeLog(donor, donorHabit.id, date, 1, "manual");

    const legacy = clone(await workspaceRepository.getWorkspaceBackup(donor)) as unknown as Record<
      string,
      unknown
    >;
    legacy.version = 2;
    delete legacy.journalEntries;
    delete legacy.goals;
    delete legacy.goalMilestones;
    delete legacy.goalLinks;
    delete legacy.goalProgressEntries;
    delete legacy.focusSessions;
    delete legacy.taskRecurrenceRules;
    delete legacy.tasks;
    delete legacy.taskEvents;
    delete legacy.calendarEvents;

    const before = await resolveSnapshot(target);
    await restoreInto(target, legacy);
    const restored = await restoredHabit(target, "Legacy historical");

    const edited = await writeLog(target, restored.id, date, 1, "manual");
    expect(summaryOf(edited.resolve, restored.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });
    expect(await resolveSnapshot(target)).toEqual(before);

    const newDate = "2026-12-09";
    const earned = await writeLog(target, restored.id, newDate, 1, "manual");
    expect(summaryOf(earned.resolve, restored.id, newDate)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
  });

  it("scopes restored-day keys per user so another user's restore cannot affect the first", async () => {
    const donor = "restore-prov-scope-donor";
    const userA = "restore-prov-scope-a";
    const userB = "restore-prov-scope-b";
    await createUser(donor);
    await createUser(userA);
    await createUser(userB);
    const donorHabit = await createHabit(donor, "Scoped historical");
    const date = "2026-12-02";
    await writeLog(donor, donorHabit.id, date, 1, "manual");
    const backup = clone(await workspaceRepository.getWorkspaceBackup(donor));

    // User A has their own habit and completes the same date before any restore.
    const habitA = await createHabit(userA, "User A habit");
    // User B restores first; that must not block user A's own activity.
    await restoreInto(userB, backup);
    const earnedA = await writeLog(userA, habitA.id, date, 1, "manual");
    expect(summaryOf(earnedA.resolve, habitA.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });

    // User B's restored historical day stays blocked.
    const restoredB = await restoredHabit(userB, "Scoped historical");
    const editedB = await writeLog(userB, restoredB.id, date, 1, "manual");
    expect(summaryOf(editedB.resolve, restoredB.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });
    expect(await resolveRepository.listCompletionAwards(userB)).toHaveLength(0);

    // When user A restores too, A's restored day is historical while A's
    // previously earned award/ledger stays preserved.
    const beforeA = await resolveSnapshot(userA);
    await restoreInto(userA, backup);
    expect(await resolveSnapshot(userA)).toEqual(beforeA);
    const restoredA = await restoredHabit(userA, "Scoped historical");
    const editedA = await writeLog(userA, restoredA.id, date, 1, "manual");
    expect(summaryOf(editedA.resolve, restoredA.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });
    expect(await resolveSnapshot(userA)).toEqual(beforeA);
    expect(await resolveRepository.getWallet(userA)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
  });
});
