import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-resolve-phase11-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

import type { HabitLog, ResolveSummaryEntry } from "@/domain/types";
import { resolveRepository } from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, resolveRuleVersions, users } from "@/server/db";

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

async function createUser(id: string) {
  await db
    .insert(users)
    .values({ id, name: id, email: `${id}@example.test`, timezone: "UTC" })
    .onConflictDoNothing();
}

async function createHabit(
  userId: string,
  name: string,
  options: { timesPerDay?: number; schedule?: Record<string, unknown> } = {}
) {
  return workspaceRepository.createHabit(userId, {
    name,
    category: "health",
    color: "#237140",
    order: 0,
    isActive: true,
    kind: "check_in",
    schedule: schedule({
      ...(options.timesPerDay ? { timesPerDay: options.timesPerDay } : {}),
      ...options.schedule,
    }),
  } as Parameters<typeof workspaceRepository.createHabit>[1]);
}

function logInput(
  habitId: string,
  date: string,
  status: 0 | 0.5 | 1,
  extra: { occurrence?: number; source?: HabitLog["source"] } = {}
) {
  return {
    habitId,
    date,
    occurrence: extra.occurrence ?? 1,
    status,
    source: extra.source ?? "manual",
    updatedAt: new Date().toISOString(),
  };
}

async function writeLogs(
  userId: string,
  logs: Array<ReturnType<typeof logInput>>
) {
  return workspaceRepository.upsertLogs(userId, logs as Parameters<typeof workspaceRepository.upsertLogs>[1]);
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

describe("RESOLVE Phase 1.1 provenance attribution", () => {
  it("fails closed for an import-only completion and awards once eligible provenance is added", async () => {
    const user = "phase11-import-then-manual";
    await createUser(user);
    const habit = await createHabit(user, "Imported first");
    const date = "2026-12-02";

    const imported = await writeLogs(user, [logInput(habit.id, date, 1, { source: "import" })]);
    expect(summaryOf(imported.resolve, habit.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });
    expect(await resolveRepository.listTransactions(user)).toHaveLength(0);

    // Editing the stored day to an eligible source makes the already-complete
    // day earn once, with the ledger source taken from the stored log.
    const manual = await writeLogs(user, [logInput(habit.id, date, 1, { source: "manual" })]);
    expect(summaryOf(manual.resolve, habit.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      kind: "earn",
      amountResolve: 10,
      source: "manual",
      habitId: habit.id,
      habitDate: date,
    });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
  });

  it("requires eligible provenance for every required occurrence regardless of batch order", async () => {
    const user = "phase11-mixed-occurrences";
    await createUser(user);
    const date = "2026-12-03";

    // One batch, occurrence 1 manual then occurrence 2 import: incomplete provenance.
    const habitA = await createHabit(user, "Mixed batch A", { timesPerDay: 2 });
    const batchA = await writeLogs(user, [
      logInput(habitA.id, date, 1, { occurrence: 1, source: "manual" }),
      logInput(habitA.id, date, 1, { occurrence: 2, source: "import" }),
    ]);
    expect(summaryOf(batchA.resolve, habitA.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });

    // Same logs in the opposite order produce the same fail-closed result.
    const habitB = await createHabit(user, "Mixed batch B", { timesPerDay: 2 });
    const batchB = await writeLogs(user, [
      logInput(habitB.id, date, 1, { occurrence: 2, source: "import" }),
      logInput(habitB.id, date, 1, { occurrence: 1, source: "manual" }),
    ]);
    expect(summaryOf(batchB.resolve, habitB.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });

    // Separate calls in either order also fail closed until every occurrence
    // has an eligible source.
    const habitC = await createHabit(user, "Mixed separate C", { timesPerDay: 2 });
    const firstC = await writeLogs(user, [
      logInput(habitC.id, date, 1, { occurrence: 2, source: "manual" }),
    ]);
    expect(summaryOf(firstC.resolve, habitC.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "partial",
    });
    const secondC = await writeLogs(user, [
      logInput(habitC.id, date, 1, { occurrence: 1, source: "import" }),
    ]);
    expect(summaryOf(secondC.resolve, habitC.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
    });

    expect(await resolveRepository.listTransactions(user)).toHaveLength(0);

    // Fixing the imported occurrence to an eligible source earns once and uses
    // the first eligible occurrence's source as the ledger source.
    const fixed = await writeLogs(user, [
      logInput(habitC.id, date, 1, { occurrence: 1, source: "timer" }),
    ]);
    expect(summaryOf(fixed.resolve, habitC.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      source: "timer",
      amountResolve: 10,
      habitId: habitC.id,
      habitDate: date,
    });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
  });

  it("derives ledger source from the first eligible stored occurrence, not the write source", async () => {
    const user = "phase11-ledger-source";
    await createUser(user);
    const habit = await createHabit(user, "Ledger source habit", { timesPerDay: 2 });
    const date = "2026-12-04";

    await writeLogs(user, [
      logInput(habit.id, date, 1, { occurrence: 1, source: "import" }),
      logInput(habit.id, date, 1, { occurrence: 2, source: "reading" }),
    ]);
    const fixed = await writeLogs(user, [
      logInput(habit.id, date, 1, { occurrence: 1, source: "journal" }),
    ]);
    expect(summaryOf(fixed.resolve, habit.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    const [transaction] = await resolveRepository.listTransactions(user);
    expect(transaction).toMatchObject({ source: "journal", amountResolve: 10 });
  });
});

describe("RESOLVE Phase 1.1 lifecycle and reconciliation", () => {
  it("reverses an edit below target and restores on recompletion without farming", async () => {
    const user = "phase11-toggle";
    await createUser(user);
    const habit = await createHabit(user, "Toggle lifecycle");
    const date = "2026-12-05";

    await writeLogs(user, [logInput(habit.id, date, 1)]);
    const reversed = await writeLogs(user, [logInput(habit.id, date, 0.5)]);
    expect(summaryOf(reversed.resolve, habit.id, date)).toMatchObject({
      outcome: "reversed",
      amount: 10,
    });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 10,
    });

    const restored = await writeLogs(user, [logInput(habit.id, date, 1)]);
    expect(summaryOf(restored.resolve, habit.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    const [award] = await resolveRepository.listCompletionAwards(user);
    expect(award).toMatchObject({ state: "awarded", earnSequence: 2, reversalSequence: 1 });

    // Repeated complete edits/replays never append another earn.
    const replay = await writeLogs(user, [logInput(habit.id, date, 1)]);
    expect(summaryOf(replay.resolve, habit.id, date)).toMatchObject({
      outcome: "already_rewarded",
      amount: 0,
    });
    expect(await resolveRepository.listTransactions(user)).toHaveLength(3);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeReversed: 10,
    });
  });

  it("does not double-credit concurrent duplicate completions", async () => {
    const user = "phase11-concurrent";
    await createUser(user);
    const habit = await createHabit(user, "Concurrent habit");
    const date = "2026-12-06";

    const results = await Promise.allSettled([
      writeLogs(user, [logInput(habit.id, date, 1)]),
      writeLogs(user, [logInput(habit.id, date, 1)]),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);

    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions.filter((tx) => tx.kind === "earn")).toHaveLength(1);
    const awards = await resolveRepository.listCompletionAwards(user);
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({ state: "awarded", earnSequence: 1 });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeReversed: 0,
    });
  });

  it("clearBareMisses reconciles only when the day status changes", async () => {
    const user = "phase11-clear-bare-misses";
    await createUser(user);
    const habit = await createHabit(user, "Bare miss habit", { timesPerDay: 2 });
    const date = "2026-12-07";

    await writeLogs(user, [
      logInput(habit.id, date, 1, { occurrence: 1 }),
      logInput(habit.id, date, 0, { occurrence: 2 }),
    ]);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(0);

    await workspaceRepository.createException(
      user,
      habit.id,
      { startDate: date, endDate: date, kind: "skip", reason: null },
      true
    );

    // Removing the bare miss and excusing the day leaves occurrence 1 complete
    // as an unscheduled completion, which qualifies once.
    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      kind: "earn",
      amountResolve: 10,
      habitId: habit.id,
      habitDate: date,
      source: "manual",
    });
    expect((await resolveRepository.listCompletionAwards(user))[0]).toMatchObject({
      state: "awarded",
      wasScheduled: false,
    });
  });

  it("inserting an exception alone never reverses an existing award", async () => {
    const user = "phase11-exception-no-reverse";
    await createUser(user);
    const plainHabit = await createHabit(user, "Plain exception habit");
    const clearHabit = await createHabit(user, "Clear exception habit");
    const date = "2026-12-08";

    await writeLogs(user, [
      logInput(plainHabit.id, date, 1),
      logInput(clearHabit.id, date, 1),
    ]);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 20,
      lifetimeEarned: 20,
    });

    await workspaceRepository.createException(
      user,
      plainHabit.id,
      { startDate: date, endDate: date, kind: "skip", reason: null },
      false
    );
    await workspaceRepository.createException(
      user,
      clearHabit.id,
      { startDate: date, endDate: date, kind: "skip", reason: null },
      true
    );

    const awards = await resolveRepository.listCompletionAwards(user);
    expect(awards).toHaveLength(2);
    expect(awards.every((award) => award.state === "awarded")).toBe(true);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(2);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 20,
      lifetimeEarned: 20,
      lifetimeReversed: 0,
    });
  });

  it("deleteException reconciles re-scheduled dates without double-awarding or double-reversing", async () => {
    const user = "phase11-delete-exception";
    await createUser(user);
    const date = "2026-12-09";

    const multiHabit = await createHabit(user, "Excused multi", { timesPerDay: 2 });
    const multiException = await workspaceRepository.createException(
      user,
      multiHabit.id,
      { startDate: date, endDate: date, kind: "skip", reason: null },
      false
    );
    // Under the exception the day is unscheduled, so one completed log earns.
    await writeLogs(user, [logInput(multiHabit.id, date, 1, { occurrence: 1 })]);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });

    await workspaceRepository.deleteException(user, multiException.id);
    // Restoring the 2x/day schedule makes the day partial again, reversing it.
    const [multiAward] = await resolveRepository.listCompletionAwards(user);
    expect(multiAward).toMatchObject({
      habitId: multiHabit.id,
      state: "reversed",
      earnSequence: 1,
      reversalSequence: 1,
    });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 10,
    });

    const singleHabit = await createHabit(user, "Excused single");
    const singleDate = "2026-12-10";
    const singleException = await workspaceRepository.createException(
      user,
      singleHabit.id,
      { startDate: singleDate, endDate: singleDate, kind: "skip", reason: null },
      false
    );
    await writeLogs(user, [logInput(singleHabit.id, singleDate, 1)]);
    const beforeDelete = await resolveRepository.listTransactions(user);
    const beforeCount = beforeDelete.length;

    await workspaceRepository.deleteException(user, singleException.id);
    // Status stays complete before and after, so no transition runs.
    const afterDelete = await resolveRepository.listTransactions(user);
    expect(afterDelete).toHaveLength(beforeCount);
    const singleAward = (await resolveRepository.listCompletionAwards(user)).find(
      (award) => award.habitId === singleHabit.id
    );
    expect(singleAward).toMatchObject({
      state: "awarded",
      earnSequence: 1,
      reversalSequence: 0,
    });
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeReversed: 10,
    });
  });

  it("schedule edits neither reverse existing awards nor create retroactive awards", async () => {
    const user = "phase11-schedule-nonreconciling";
    await createUser(user);
    const habit = await createHabit(user, "Schedule change habit");
    const awardedDate = "2026-12-11";

    await writeLogs(user, [logInput(habit.id, awardedDate, 1)]);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });

    await workspaceRepository.updateHabit(user, habit.id, {
      schedule: schedule({
        cadence: "interval",
        intervalDays: 2,
        effectiveFrom: awardedDate,
        anchorDate: "2026-12-12",
      }) as Parameters<typeof workspaceRepository.updateHabit>[2]["schedule"],
    });
    const award = (await resolveRepository.listCompletionAwards(user))[0];
    expect(award).toMatchObject({ state: "awarded", earnSequence: 1 });
    expect(await resolveRepository.listTransactions(user)).toHaveLength(1);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeReversed: 0,
    });

    // A day that was previously outside the schedule and only holds an import
    // completion must not be backfilled by a later schedule edit.
    const futureHabit = await createHabit(user, "Future schedule habit", {
      schedule: { effectiveFrom: "2026-12-15", anchorDate: "2026-12-15" },
    });
    const unscheduledDate = "2026-12-12";
    await writeLogs(user, [logInput(futureHabit.id, unscheduledDate, 1, { source: "import" })]);
    await workspaceRepository.updateHabit(user, futureHabit.id, {
      schedule: schedule({ effectiveFrom: RULE_LAUNCH, anchorDate: RULE_LAUNCH }) as Parameters<
        typeof workspaceRepository.updateHabit
      >[2]["schedule"],
    });
    const futureAwards = (await resolveRepository.listCompletionAwards(user)).filter(
      (row) => row.habitId === futureHabit.id
    );
    expect(futureAwards).toHaveLength(0);
    expect(
      (await resolveRepository.listTransactions(user)).filter(
        (tx) => tx.habitId === futureHabit.id
      )
    ).toHaveLength(0);
    expect(await resolveRepository.getWallet(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
    });
  });
});
