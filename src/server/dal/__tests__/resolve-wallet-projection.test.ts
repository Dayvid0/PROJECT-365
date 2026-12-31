import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-wallet-projection-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import { resolveRepository } from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, resolveRuleVersions, resolveWallets, users } from "@/server/db";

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

describe("wallet projection reads and verification", () => {
  it("keeps projection and ledger consistent through earnings, reversals, recompletions and repeated reads", async () => {
    const user = "wallet-projection-lifecycle";
    await createUser(user);

    // Fresh user: no wallet row and zero ledger is consistent.
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
    const emptyRead = await resolveRepository.getWalletActivity(user);
    expect(emptyRead.summary).toEqual({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeSpent: 0,
      lifetimeReversed: 0,
    });
    expect(emptyRead.activity).toEqual([]);

    const habit = await createHabit(user, "Projection habit");
    const date = "2026-12-02";

    await writeLog(user, habit.id, date, 1);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
    expect((await resolveRepository.getWalletActivity(user)).summary).toEqual(
      await resolveRepository.recomputeWalletFromLedger(user)
    );

    await workspaceRepository.deleteLog(user, { habitId: habit.id, date, occurrence: 1 });
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
    expect((await resolveRepository.getWalletActivity(user)).summary).toEqual({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeSpent: 0,
      lifetimeReversed: 10,
    });

    await writeLog(user, habit.id, date, 1);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
    const expected = {
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeSpent: 0,
      lifetimeReversed: 10,
    };
    expect((await resolveRepository.getWalletActivity(user)).summary).toEqual(expected);

    // Repeated ordinary reads stay consistent and never mutate the ledger.
    const ledgerBefore = await resolveRepository.listTransactions(user);
    for (let index = 0; index < 3; index += 1) {
      const read = await resolveRepository.getWalletActivity(user);
      expect(read.summary).toEqual(expected);
      expect(read.activity).toHaveLength(3);
    }
    expect(await resolveRepository.listTransactions(user)).toEqual(ledgerBefore);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
  });

  it("reports projection tampering, serves the projection on reads, and repairs only the projection", async () => {
    const user = "wallet-projection-tamper";
    await createUser(user);
    const habit = await createHabit(user, "Tamper habit");
    const date = "2026-12-03";
    await writeLog(user, habit.id, date, 1);

    await db
      .update(resolveWallets)
      .set({
        availableBalance: 999,
        lifetimeEarned: 888,
        lifetimeSpent: 5,
        lifetimeReversed: 7,
      })
      .where(eq(resolveWallets.userId, user));

    const verification = await resolveRepository.verifyWalletProjection(user);
    expect(verification.consistent).toBe(false);
    expect(verification.discrepancies).toEqual([
      { field: "availableBalance", projected: 999, ledger: 10 },
      { field: "lifetimeEarned", projected: 888, ledger: 10 },
      { field: "lifetimeSpent", projected: 5, ledger: 0 },
      { field: "lifetimeReversed", projected: 7, ledger: 0 },
    ]);

    // Ordinary reads serve the wallet projection (not a ledger recomputation).
    const tamperedRead = await resolveRepository.getWalletActivity(user);
    expect(tamperedRead.summary).toEqual({
      availableBalance: 999,
      lifetimeEarned: 888,
      lifetimeSpent: 5,
      lifetimeReversed: 7,
    });
    expect(tamperedRead.activity).toHaveLength(1);

    const ledgerBefore = await resolveRepository.listTransactions(user);
    const repaired = await resolveRepository.recomputeWallet(user);
    expect(repaired).toEqual({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeSpent: 0,
      lifetimeReversed: 0,
    });
    expect(await resolveRepository.listTransactions(user)).toEqual(ledgerBefore);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
    expect((await resolveRepository.getWalletActivity(user)).summary).toEqual(repaired);
  });

  it("falls back to read-only ledger totals when no wallet row exists", async () => {
    const user = "wallet-projection-fallback";
    await createUser(user);
    const habit = await createHabit(user, "Fallback habit");
    await writeLog(user, habit.id, "2026-12-04", 1);

    await db.delete(resolveWallets).where(eq(resolveWallets.userId, user));

    const verification = await resolveRepository.verifyWalletProjection(user);
    expect(verification.consistent).toBe(false);
    expect(verification.discrepancies).toEqual([
      { field: "availableBalance", projected: 0, ledger: 10 },
      { field: "lifetimeEarned", projected: 0, ledger: 10 },
    ]);

    const read = await resolveRepository.getWalletActivity(user);
    expect(read.summary).toEqual({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeSpent: 0,
      lifetimeReversed: 0,
    });
    expect(read.activity).toHaveLength(1);
    // Read-only fallback must not create or write the projection row.
    expect(await resolveRepository.getWallet(user)).toBeNull();

    await resolveRepository.recomputeWallet(user);
    expect(await resolveRepository.verifyWalletProjection(user)).toEqual({
      consistent: true,
      discrepancies: [],
    });
  });
});
