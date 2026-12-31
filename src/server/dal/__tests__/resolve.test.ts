import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-resolve-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir, apiUserId: "resolve-api-user" };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (task: (() => unknown) | Promise<unknown>) => {
      void Promise.resolve(typeof task === "function" ? task() : task).catch(() => undefined);
    },
  };
});
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({
        user: { id: fixture.apiUserId },
        session: { userId: fixture.apiUserId },
      }),
    },
  },
}));

import { DELETE as deleteLogRoute, PUT as saveLogsRoute } from "@/app/api/workspace/logs/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import {
  planResolveDay,
  recomputeWalletTotals,
  resolveLaunchDate,
} from "@/domain/resolve";
import { localDateForInstant } from "@/domain/schedule";
import type { HabitLog, ResolveSummaryEntry } from "@/domain/types";
import { NotFoundError, ValidationError } from "@/server/dal/errors";
import { focusRepository } from "@/server/dal/focus-repository";
import { journalRepository } from "@/server/dal/journal-repository";
import {
  resolveRepository,
} from "@/server/dal/resolve-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import {
  db,
  libsqlClient,
  resolveRuleVersions,
  resolveWallets,
  restoreHistory,
  users,
} from "@/server/db";

const origin = "http://localhost";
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

async function createHabit(
  userId: string,
  name: string,
  options: {
    kind?: "check_in" | "timer" | "count";
    targetDurationSeconds?: number;
    schedule?: Record<string, unknown>;
  } = {}
) {
  return workspaceRepository.createHabit(userId, {
    name,
    category: "health",
    color: "#237140",
    order: 0,
    isActive: true,
    kind: options.kind ?? "check_in",
    ...(options.targetDurationSeconds
      ? { targetDurationSeconds: options.targetDurationSeconds }
      : {}),
    schedule: schedule(options.schedule),
  } as Parameters<typeof workspaceRepository.createHabit>[1]);
}

async function writeLog(
  userId: string,
  habitId: string,
  date: string,
  status: 0 | 0.5 | 1,
  extra: Partial<{
    occurrence: number;
    source: HabitLog["source"];
    value: number | null;
    unit: string | null;
    note: string | null;
  }> = {}
) {
  return workspaceRepository.upsertLogs(userId, [
    {
      habitId,
      date,
      occurrence: extra.occurrence ?? 1,
      status,
      source: extra.source ?? "manual",
      ...(extra.value !== undefined ? { value: extra.value } : {}),
      ...(extra.unit !== undefined ? { unit: extra.unit } : {}),
      ...(extra.note !== undefined ? { note: extra.note } : {}),
      updatedAt: new Date().toISOString(),
    },
  ]);
}

async function walletOf(userId: string) {
  return resolveRepository.getWallet(userId);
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
  // Explicit launch rule so tests never depend on the default env fallback.
  await db.insert(resolveRuleVersions).values({
    version: 1,
    pointsPerQualifyingDay: 10,
    effectiveFromDate: RULE_LAUNCH,
    isActive: true,
  });
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("RESOLVE pure rules", () => {
  it("resolves the launch date from env overrides with documented validation", () => {
    expect(resolveLaunchDate({ RESOLVE_LAUNCH_DATE: "2026-03-01" })).toBe("2026-03-01");
    expect(resolveLaunchDate({ RESOLVE_LAUNCH_AT: "2026-03-01T23:30:00-05:00" })).toBe("2026-03-02");
    expect(resolveLaunchDate({ RESOLVE_LAUNCH_DATE: "not-a-date" })).toBeNull();
    expect(resolveLaunchDate({ RESOLVE_LAUNCH_DATE: "2026-13-99" })).toBeNull();
    expect(resolveLaunchDate({ RESOLVE_LAUNCH_DATE: "2026-02-30" })).toBeNull();
    expect(resolveLaunchDate({ RESOLVE_LAUNCH_DATE: "" })).toBeNull();
    expect(resolveLaunchDate({})).toBeNull();
  });

  it("reconstructs wallet totals from the append-only ledger", () => {
    expect(
      recomputeWalletTotals([
        { kind: "earn", amountResolve: 10 },
        { kind: "earn", amountResolve: 10 },
        { kind: "reversal", amountResolve: -10 },
        { kind: "adjustment", amountResolve: 5 },
        { kind: "spend", amountResolve: -7 },
        { kind: "refund", amountResolve: 2 },
      ])
    ).toEqual({
      availableBalance: 10,
      lifetimeEarned: 15,
      lifetimeSpent: 5,
      lifetimeReversed: 10,
    });
  });

  it("never awards an ineligible transition and reverses an awarded day", () => {
    const rule = { version: 1, pointsPerQualifyingDay: 10 };
    expect(
      planResolveDay({
        before: undefined,
        after: 1,
        source: "import",
        habitActive: true,
        rule,
        award: null,
      })
    ).toEqual({ kind: "ineligible", reason: "excluded_source" });
    expect(
      planResolveDay({
        before: undefined,
        after: 1,
        source: "manual",
        habitActive: true,
        rule: null,
        award: null,
      })
    ).toEqual({ kind: "ineligible", reason: "before_launch" });
    expect(
      planResolveDay({
        before: undefined,
        after: 1,
        source: "manual",
        habitActive: false,
        rule,
        award: null,
      })
    ).toEqual({ kind: "ineligible", reason: "inactive" });
    expect(
      planResolveDay({
        before: undefined,
        after: 0.5,
        source: "manual",
        habitActive: true,
        rule,
        award: null,
      })
    ).toEqual({ kind: "ineligible", reason: "partial" });
    expect(
      planResolveDay({
        before: 1,
        after: 0,
        source: "manual",
        habitActive: false,
        rule,
        award: {
          state: "awarded",
          earnSequence: 1,
          reversalSequence: 0,
          activeTxId: "tx-1",
          activeEarnAmount: 10,
        },
      })
    ).toEqual({
      kind: "reverse",
      amount: 10,
      ruleVersion: 1,
      reversalSequence: 1,
      referenceTxId: "tx-1",
    });
  });
});

describe("RESOLVE award ledger", () => {
  it("awards 10 once per qualifying day and ignores duplicate completions", async () => {
    const user = "resolve-award-user";
    await createUser(user);
    const habit = await createHabit(user, "Award habit");
    const date = "2026-12-02";

    const first = await writeLog(user, habit.id, date, 1);
    expect(first.resolve).toEqual([
      {
        outcome: "awarded",
        habitId: habit.id,
        habitDate: date,
        habitName: "Award habit",
        amount: 10,
      },
    ]);

    const wallet = await walletOf(user);
    expect(wallet).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeSpent: 0,
      lifetimeReversed: 0,
    });

    const awards = await resolveRepository.listCompletionAwards(user);
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({
      habitId: habit.id,
      habitDate: date,
      state: "awarded",
      earnSequence: 1,
      reversalSequence: 0,
      wasScheduled: true,
      timezone: "UTC",
    });
    expect(awards[0]?.activeTxId).toBeTruthy();

    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      kind: "earn",
      amountResolve: 10,
      habitId: habit.id,
      habitDate: date,
      source: "manual",
      ruleVersion: 1,
      completionAwardId: awards[0]!.id,
      idempotencyKey: `habit-complete:${awards[0]!.id}:1`,
      referenceTxId: null,
    });

    // Exact replay and an applied edit that keeps the day complete both report
    // already_rewarded without appending a second ledger row.
    const replay = await writeLog(user, habit.id, date, 1);
    expect(summaryOf(replay.resolve, habit.id, date)).toMatchObject({
      outcome: "already_rewarded",
      amount: 0,
    });
    const appliedDuplicate = await writeLog(user, habit.id, date, 1, { note: "still done" });
    expect(summaryOf(appliedDuplicate.resolve, habit.id, date)).toMatchObject({
      outcome: "already_rewarded",
      amount: 0,
    });
    expect(await resolveRepository.listTransactions(user)).toHaveLength(1);
    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
  });

  it("reverses, recompletes and toggles with a net-correct ledger-reconstructable wallet", async () => {
    const user = "resolve-toggle-user";
    await createUser(user);
    const habit = await createHabit(user, "Toggle habit");
    const date = "2026-12-03";

    await writeLog(user, habit.id, date, 1);
    const [firstAward] = await resolveRepository.listCompletionAwards(user);
    const firstEarn = (await resolveRepository.listTransactions(user)).find(
      (tx) => tx.kind === "earn"
    );
    expect(firstAward?.state).toBe("awarded");
    expect(firstEarn?.amountResolve).toBe(10);

    const reversed = await workspaceRepository.deleteLog(user, {
      habitId: habit.id,
      date,
      occurrence: 1,
    });
    expect(reversed).toEqual([
      {
        outcome: "reversed",
        habitId: habit.id,
        habitDate: date,
        habitName: "Toggle habit",
        amount: 10,
      },
    ]);

    let award = (await resolveRepository.listCompletionAwards(user))[0];
    expect(award).toMatchObject({
      id: firstAward!.id,
      state: "reversed",
      activeTxId: null,
      earnSequence: 1,
      reversalSequence: 1,
    });
    expect(award?.reversedAt).toBeTruthy();

    let transactions = await resolveRepository.listTransactions(user);
    const firstReversal = transactions.find((tx) => tx.kind === "reversal");
    expect(firstReversal).toMatchObject({
      amountResolve: -10,
      completionAwardId: firstAward!.id,
      referenceTxId: firstEarn!.id,
      idempotencyKey: `habit-reversed:${firstAward!.id}:1`,
    });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeSpent: 0,
      lifetimeReversed: 10,
    });

    // Duplicate reversal protection: a miss write on the already-reversed day
    // cannot append another reversal.
    const miss = await writeLog(user, habit.id, date, 0);
    expect(summaryOf(miss.resolve, habit.id, date)).toBeUndefined();
    expect((await resolveRepository.listTransactions(user)).filter((tx) => tx.kind === "reversal"))
      .toHaveLength(1);

    // Recompletion after reversal bumps earn_sequence instead of duplicating the award row.
    const recompleted = await writeLog(user, habit.id, date, 1);
    expect(summaryOf(recompleted.resolve, habit.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    const awardsAfterRecomplete = await resolveRepository.listCompletionAwards(user);
    expect(awardsAfterRecomplete).toHaveLength(1);
    award = awardsAfterRecomplete[0];
    expect(award).toMatchObject({
      id: firstAward!.id,
      state: "awarded",
      earnSequence: 2,
      reversalSequence: 1,
    });
    transactions = await resolveRepository.listTransactions(user);
    const secondEarn = transactions.find(
      (tx) => tx.idempotencyKey === `habit-complete:${firstAward!.id}:2`
    );
    expect(secondEarn).toMatchObject({
      kind: "earn",
      amountResolve: 10,
      completionAwardId: firstAward!.id,
      referenceTxId: null,
    });
    expect(secondEarn?.id).not.toBe(firstEarn!.id);
    expect(award?.activeTxId).toBe(secondEarn!.id);
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 10,
      lifetimeEarned: 10,
      lifetimeSpent: 0,
      lifetimeReversed: 10,
    });

    // Second toggle cycle.
    await workspaceRepository.deleteLog(user, { habitId: habit.id, date, occurrence: 1 });
    transactions = await resolveRepository.listTransactions(user);
    const secondReversal = transactions.find(
      (tx) => tx.idempotencyKey === `habit-reversed:${firstAward!.id}:2`
    );
    expect(secondReversal).toMatchObject({
      amountResolve: -10,
      referenceTxId: secondEarn!.id,
    });
    expect((await resolveRepository.listCompletionAwards(user))[0]).toMatchObject({
      state: "reversed",
      activeTxId: null,
      earnSequence: 2,
      reversalSequence: 2,
    });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 20,
    });

    const ledgerTotals = await resolveRepository.recomputeWalletFromLedger(user);
    expect(ledgerTotals).toEqual({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeSpent: 0,
      lifetimeReversed: 20,
    });

    // Corrupt the projection, then rebuild it purely from the ledger.
    await db
      .update(resolveWallets)
      .set({ availableBalance: 999, lifetimeEarned: 999 })
      .where(eq(resolveWallets.userId, user));
    const repaired = await resolveRepository.recomputeWallet(user);
    expect(repaired).toEqual(ledgerTotals);
    expect(await walletOf(user)).toMatchObject(ledgerTotals);
  });

  it("does not award partial or multi-occurrence partial days", async () => {
    const user = "resolve-partial-user";
    await createUser(user);
    const multi = await createHabit(user, "Multi occurrence", { schedule: { timesPerDay: 2 } });
    const date = "2026-12-04";

    const firstOccurrence = await writeLog(user, multi.id, date, 1, { occurrence: 1 });
    expect(summaryOf(firstOccurrence.resolve, multi.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "partial",
      amount: 0,
    });
    const partialSecond = await writeLog(user, multi.id, date, 0.5, { occurrence: 2 });
    expect(summaryOf(partialSecond.resolve, multi.id, date)).toMatchObject({
      outcome: "ineligible",
      reason: "partial",
      amount: 0,
    });
    expect(await resolveRepository.listCompletionAwards(user)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(0);
    expect(await walletOf(user)).toBeNull();

    const full = await writeLog(user, multi.id, date, 1, { occurrence: 2 });
    expect(summaryOf(full.resolve, multi.id, date)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    expect((await resolveRepository.listCompletionAwards(user))[0]).toMatchObject({
      wasScheduled: true,
      state: "awarded",
    });
    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });

    // Dropping back to partial reverses the award.
    const dropped = await workspaceRepository.deleteLog(user, {
      habitId: multi.id,
      date,
      occurrence: 2,
    });
    expect(summaryOf(dropped, multi.id, date)).toMatchObject({
      outcome: "reversed",
      amount: 10,
    });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 10,
    });

    const single = await createHabit(user, "Single occurrence");
    const singleDate = "2026-12-05";
    const partial = await writeLog(user, single.id, singleDate, 0.5);
    expect(summaryOf(partial.resolve, single.id, singleDate)).toMatchObject({
      outcome: "ineligible",
      reason: "partial",
    });
    const complete = await writeLog(user, single.id, singleDate, 1);
    expect(summaryOf(complete.resolve, single.id, singleDate)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
  });

  it("earns only from manual, timer, focus, journal and reading sources", async () => {
    const user = "resolve-source-user";
    await createUser(user);

    const importHabit = await createHabit(user, "Imported habit");
    const importResult = await writeLog(user, importHabit.id, "2026-12-05", 1, {
      source: "import",
    });
    expect(summaryOf(importResult.resolve, importHabit.id, "2026-12-05")).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });

    const systemHabit = await createHabit(user, "System habit");
    const systemResult = await writeLog(user, systemHabit.id, "2026-12-06", 1, {
      source: "system",
    });
    expect(summaryOf(systemResult.resolve, systemHabit.id, "2026-12-06")).toMatchObject({
      outcome: "ineligible",
      reason: "excluded_source",
      amount: 0,
    });

    // Focus source: completed focus session linked to a check-in habit.
    const focusHabit = await createHabit(user, "Focus habit");
    const focusSession = await focusRepository.start(
      user,
      { kind: "focus", linkedEntityType: "habit", linkedEntityId: focusHabit.id },
      new Date("2026-12-07T10:00:00.000Z")
    );
    await focusRepository.applyAction(
      user,
      focusSession.id,
      "complete",
      null,
      new Date("2026-12-07T10:10:00.000Z")
    );

    // Timer source: completed timer-linked session at target duration.
    const timerHabit = await createHabit(user, "Timer habit", {
      kind: "timer",
      targetDurationSeconds: 120,
      schedule: { targetDurationSeconds: 120 },
    });
    const timerSession = await focusRepository.start(
      user,
      { kind: "focus", linkedEntityType: "habit", linkedEntityId: timerHabit.id },
      new Date("2026-12-10T10:00:00.000Z")
    );
    await focusRepository.applyAction(
      user,
      timerSession.id,
      "complete",
      null,
      new Date("2026-12-10T10:02:00.000Z")
    );

    // Journal source: saving an entry checks in the linked journal habit.
    const journalHabit = await createHabit(user, "Journal habit");
    await workspaceRepository.updatePreferences(user, { journalHabitId: journalHabit.id });
    await journalRepository.create(user, {
      entryDate: "2026-12-08",
      body: "Wrote a reflection for RESOLVE.",
    });

    // Reading source: a qualifying reading session checks in the linked habit.
    const readingHabit = await createHabit(user, "Reading habit");
    const book = await workspaceRepository.createReadingBook(user, {
      habitId: readingHabit.id,
      title: "Test Book",
      author: "Test Author",
      totalPages: 100,
    });
    await workspaceRepository.upsertReadingSession(user, {
      bookId: book.id,
      date: "2026-12-09",
      startPage: 0,
      endPage: 10,
      pagesRead: 10,
      minutes: 0,
    });

    const awards = await resolveRepository.listCompletionAwards(user);
    const byHabit = new Map(awards.map((award) => [award.habitId, award]));
    expect(awards).toHaveLength(4);
    expect(byHabit.get(focusHabit.id)?.habitDate).toBe("2026-12-07");
    expect(byHabit.get(journalHabit.id)?.habitDate).toBe("2026-12-08");
    expect(byHabit.get(readingHabit.id)?.habitDate).toBe("2026-12-09");
    expect(byHabit.get(timerHabit.id)?.habitDate).toBe("2026-12-10");

    const transactions = await resolveRepository.listTransactions(user);
    const sources = transactions.map((tx) => tx.source).sort();
    expect(sources).toEqual(["focus", "journal", "reading", "timer"]);
    expect(transactions.every((tx) => tx.amountResolve === 10)).toBe(true);

    const logs = await workspaceRepository.listLogs(user, "2026-12");
    expect(logs.find((log) => log.habitId === focusHabit.id)?.source).toBe("focus");
    expect(logs.find((log) => log.habitId === timerHabit.id)?.source).toBe("timer");
    expect(logs.find((log) => log.habitId === journalHabit.id)?.source).toBe("journal");
    expect(logs.find((log) => log.habitId === readingHabit.id)?.source).toBe("reading");

    expect(await walletOf(user)).toMatchObject({
      availableBalance: 40,
      lifetimeEarned: 40,
      lifetimeSpent: 0,
      lifetimeReversed: 0,
    });
  });

  it("does not award before launch and never backfills pre-launch days", async () => {
    const user = "resolve-launch-user";
    await createUser(user);
    const habit = await createHabit(user, "Pre-launch habit", {
      schedule: { effectiveFrom: "2026-11-01", anchorDate: "2026-11-01" },
    });
    const preLaunch = "2026-11-30";

    const first = await writeLog(user, habit.id, preLaunch, 1);
    expect(summaryOf(first.resolve, habit.id, preLaunch)).toMatchObject({
      outcome: "ineligible",
      reason: "before_launch",
      amount: 0,
    });

    await writeLog(user, habit.id, preLaunch, 0);
    const retried = await writeLog(user, habit.id, preLaunch, 1);
    expect(summaryOf(retried.resolve, habit.id, preLaunch)).toMatchObject({
      outcome: "ineligible",
      reason: "before_launch",
    });
    expect(await resolveRepository.listCompletionAwards(user)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(0);
    expect(await walletOf(user)).toBeNull();

    const launchDay = "2026-12-01";
    const boundary = await writeLog(user, habit.id, launchDay, 1);
    expect(summaryOf(boundary.resolve, habit.id, launchDay)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
  });

  it("treats archived habits as ineligible for new awards while still reversing", async () => {
    const user = "resolve-archive-user";
    await createUser(user);
    const habit = await createHabit(user, "Archived habit");
    const awardedDate = "2026-12-11";
    const newDate = "2026-12-12";

    await writeLog(user, habit.id, awardedDate, 1);
    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });

    await workspaceRepository.updateHabit(user, habit.id, { isActive: false });

    const newCompletion = await writeLog(user, habit.id, newDate, 1);
    expect(summaryOf(newCompletion.resolve, habit.id, newDate)).toMatchObject({
      outcome: "ineligible",
      reason: "inactive",
      amount: 0,
    });
    expect(
      (await resolveRepository.listCompletionAwards(user)).filter(
        (award) => award.habitDate === newDate
      )
    ).toHaveLength(0);

    const reversed = await workspaceRepository.deleteLog(user, {
      habitId: habit.id,
      date: awardedDate,
      occurrence: 1,
    });
    expect(summaryOf(reversed, habit.id, awardedDate)).toMatchObject({
      outcome: "reversed",
      amount: 10,
    });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 10,
    });

    const recomplete = await writeLog(user, habit.id, awardedDate, 1);
    expect(summaryOf(recomplete.resolve, habit.id, awardedDate)).toMatchObject({
      outcome: "ineligible",
      reason: "inactive",
    });
    expect((await resolveRepository.listCompletionAwards(user))[0]).toMatchObject({
      habitDate: awardedDate,
      state: "reversed",
      activeTxId: null,
    });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 10,
    });
  });

  it("awards unscheduled optional completions and freezes the schedule snapshot at first award", async () => {
    const user = "resolve-schedule-user";
    await createUser(user);

    const futureScheduleHabit = await createHabit(user, "Unscheduled optional", {
      schedule: { effectiveFrom: "2026-12-15", anchorDate: "2026-12-15" },
    });
    const unscheduledDate = "2026-12-13";
    const unscheduled = await writeLog(user, futureScheduleHabit.id, unscheduledDate, 1);
    expect(summaryOf(unscheduled.resolve, futureScheduleHabit.id, unscheduledDate)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    let award = (await resolveRepository.listCompletionAwards(user)).find(
      (row) => row.habitId === futureScheduleHabit.id
    );
    expect(award).toMatchObject({
      habitDate: unscheduledDate,
      wasScheduled: false,
      scheduleVersion: null,
      scheduleSnapshot: null,
    });

    const snapshotHabit = await createHabit(user, "Snapshot habit");
    const snapshotDate = "2026-12-14";
    await writeLog(user, snapshotHabit.id, snapshotDate, 1);
    award = (await resolveRepository.listCompletionAwards(user)).find(
      (row) => row.habitId === snapshotHabit.id
    );
    expect(award).toMatchObject({
      habitDate: snapshotDate,
      wasScheduled: true,
      scheduleVersion: 1,
      scheduleSnapshot: expect.objectContaining({ version: 1, cadence: "daily" }),
    });
    const originalSnapshot = award!.scheduleSnapshot;

    // New schedule makes the date unscheduled; the first award's snapshot must stay intact.
    await workspaceRepository.updateHabit(user, snapshotHabit.id, {
      schedule: schedule({
        cadence: "interval",
        intervalDays: 2,
        effectiveFrom: snapshotDate,
        anchorDate: "2026-12-15",
      }) as Parameters<typeof workspaceRepository.updateHabit>[2]["schedule"],
    });
    await workspaceRepository.deleteLog(user, {
      habitId: snapshotHabit.id,
      date: snapshotDate,
      occurrence: 1,
    });
    const recompleted = await writeLog(user, snapshotHabit.id, snapshotDate, 1);
    expect(summaryOf(recompleted.resolve, snapshotHabit.id, snapshotDate)).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });
    const awards = (await resolveRepository.listCompletionAwards(user)).filter(
      (row) => row.habitId === snapshotHabit.id
    );
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({
      state: "awarded",
      earnSequence: 2,
      wasScheduled: true,
      scheduleVersion: 1,
      scheduleSnapshot: originalSnapshot,
    });
    const secondEarn = (await resolveRepository.listTransactions(user)).find(
      (tx) =>
        tx.habitId === snapshotHabit.id &&
        tx.idempotencyKey === `habit-complete:${awards[0]!.id}:2`
    );
    expect(secondEarn?.metadata).toMatchObject({ earnSequence: 2, wasScheduled: true, scheduleVersion: 1 });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 20,
      lifetimeEarned: 20,
      lifetimeReversed: 10,
    });
  });

  it("attributes awards to each user's local calendar date across timezones", async () => {
    const kiritimati = "resolve-tz-kiritimati";
    const losAngeles = "resolve-tz-la";
    await createUser(kiritimati, "Pacific/Kiritimati");
    await createUser(losAngeles, "America/Los_Angeles");
    const kiritimatiHabit = await createHabit(kiritimati, "Kiritimati habit");
    const losAngelesHabit = await createHabit(losAngeles, "LA habit");

    const instant = "2026-12-05T02:00:00.000Z";
    const kiritimatiDate = localDateForInstant(instant, "Pacific/Kiritimati");
    const losAngelesDate = localDateForInstant(instant, "America/Los_Angeles");
    expect(kiritimatiDate).toBe("2026-12-05");
    expect(losAngelesDate).toBe("2026-12-04");

    const kiriResult = await writeLog(kiritimati, kiritimatiHabit.id, kiritimatiDate, 1);
    const laResult = await writeLog(losAngeles, losAngelesHabit.id, losAngelesDate, 1);
    expect(summaryOf(kiriResult.resolve, kiritimatiHabit.id, kiritimatiDate)?.outcome).toBe(
      "awarded"
    );
    expect(summaryOf(laResult.resolve, losAngelesHabit.id, losAngelesDate)?.outcome).toBe(
      "awarded"
    );

    const kiriAward = (await resolveRepository.listCompletionAwards(kiritimati))[0];
    const laAward = (await resolveRepository.listCompletionAwards(losAngeles))[0];
    expect(kiriAward).toMatchObject({
      habitDate: kiritimatiDate,
      timezone: "Pacific/Kiritimati",
      state: "awarded",
    });
    expect(laAward).toMatchObject({
      habitDate: losAngelesDate,
      timezone: "America/Los_Angeles",
      state: "awarded",
    });
    const kiriTx = (await resolveRepository.listTransactions(kiritimati))[0];
    const laTx = (await resolveRepository.listTransactions(losAngeles))[0];
    expect(kiriTx).toMatchObject({ habitDate: kiritimatiDate, timezone: "Pacific/Kiritimati" });
    expect(laTx).toMatchObject({ habitDate: losAngelesDate, timezone: "America/Los_Angeles" });
  });

  it("isolates awards, wallets and reversals per user", async () => {
    const userA = "resolve-isolation-a";
    const userB = "resolve-isolation-b";
    await createUser(userA);
    await createUser(userB);
    const habitA = await createHabit(userA, "Isolation A");
    const habitB = await createHabit(userB, "Isolation B");
    const date = "2026-12-16";

    await writeLog(userA, habitA.id, date, 1);
    expect(await walletOf(userA)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
    expect(await walletOf(userB)).toBeNull();
    expect(await resolveRepository.listCompletionAwards(userB)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(userB)).toHaveLength(0);

    await expect(writeLog(userB, habitA.id, date, 1)).rejects.toThrow(ValidationError);
    await expect(
      workspaceRepository.deleteLog(userB, { habitId: habitA.id, date, occurrence: 1 })
    ).rejects.toThrow(NotFoundError);

    const awardA = (await resolveRepository.listCompletionAwards(userA))[0];
    expect(awardA).toMatchObject({ habitId: habitA.id, state: "awarded" });
    expect(await walletOf(userA)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
    expect(await resolveRepository.listTransactions(userA)).toHaveLength(1);

    await writeLog(userB, habitB.id, date, 1);
    expect(await walletOf(userB)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
    expect(await walletOf(userA)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
    expect(await resolveRepository.listTransactions(userA)).toHaveLength(1);
    expect(await resolveRepository.listTransactions(userB)).toHaveLength(1);
  });

  it("reports server-computed RESOLVE summaries through the logs API", async () => {
    const user = fixture.apiUserId;
    await createUser(user);
    const habit = await createHabit(user, "API habit");
    const date = "2026-12-18";
    const request = (path: string, method: string, body?: unknown) =>
      new Request(`${origin}/api/workspace/${path}`, {
        method,
        headers: { "content-type": "application/json", [WORKSPACE_SCOPE_HEADER]: user },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const putResponse = await saveLogsRoute(
      request("logs", "PUT", [
        {
          habitId: habit.id,
          date,
          occurrence: 1,
          status: 1,
          source: "manual",
          updatedAt: new Date().toISOString(),
          // A client cannot supply or inflate its own reward summary.
          resolve: [{ outcome: "awarded", amount: 999 }],
        },
      ])
    );
    expect(putResponse.status).toBe(200);
    const putBody = (await putResponse.json()) as {
      saved: number;
      results: Array<{ outcome: string }>;
      resolve: ResolveSummaryEntry[];
    };
    expect(putBody.saved).toBe(1);
    expect(putBody.results[0]?.outcome).toBe("applied");
    expect(putBody.resolve).toEqual([
      {
        outcome: "awarded",
        habitId: habit.id,
        habitDate: date,
        habitName: "API habit",
        amount: 10,
      },
    ]);

    const duplicateResponse = await saveLogsRoute(
      request("logs", "PUT", [
        {
          habitId: habit.id,
          date,
          occurrence: 1,
          status: 1,
          source: "manual",
          note: "duplicate",
          updatedAt: new Date().toISOString(),
        },
      ])
    );
    expect(duplicateResponse.status).toBe(200);
    const duplicateBody = (await duplicateResponse.json()) as {
      resolve: ResolveSummaryEntry[];
    };
    expect(duplicateBody.resolve).toEqual([
      expect.objectContaining({ outcome: "already_rewarded", amount: 0 }),
    ]);

    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
    expect((await resolveRepository.listTransactions(user))[0]?.amountResolve).toBe(10);

    const deleteResponse = await deleteLogRoute(
      request(`logs?habitId=${habit.id}&date=${date}&occurrence=1`, "DELETE")
    );
    expect(deleteResponse.status).toBe(200);
    const deleteBody = (await deleteResponse.json()) as {
      deleted: boolean;
      resolve: ResolveSummaryEntry[];
    };
    expect(deleteBody).toEqual({
      deleted: true,
      resolve: [
        {
          outcome: "reversed",
          habitId: habit.id,
          habitDate: date,
          habitName: "API habit",
          amount: 10,
        },
      ],
    });
    expect(await walletOf(user)).toMatchObject({
      availableBalance: 0,
      lifetimeEarned: 0,
      lifetimeReversed: 10,
    });
  });

  it("erases RESOLVE ledger, awards and wallet on account deletion", async () => {
    const user = "resolve-delete-user";
    await createUser(user);
    const habit = await createHabit(user, "Delete habit");
    await writeLog(user, habit.id, "2026-12-17", 1);
    expect(await walletOf(user)).toMatchObject({ availableBalance: 10, lifetimeEarned: 10 });
    expect(await resolveRepository.listTransactions(user)).toHaveLength(1);

    await db.insert(restoreHistory).values({
      id: "restore-history-delete-test",
      userId: user,
      habitId: "nonexistent-habit-id", // no FK on habit_id by design
      date: "2026-12-01",
    });

    await workspaceRepository.deleteAccount(user, `${user}@example.test`);

    expect(await resolveRepository.listCompletionAwards(user)).toHaveLength(0);
    expect(await resolveRepository.listTransactions(user)).toHaveLength(0);
    expect(await walletOf(user)).toBeNull();
    const [remainingRestoreHistory] = await db
      .select()
      .from(restoreHistory)
      .where(eq(restoreHistory.userId, user))
      .limit(1);
    expect(remainingRestoreHistory).toBeUndefined();
    const [remainingUser] = await db.select().from(users).where(eq(users.id, user)).limit(1);
    expect(remainingUser).toBeUndefined();
  });

  it("applies the versioned rule governing each habit date", async () => {
    const user = "resolve-rule-user";
    await createUser(user);
    const habit = await createHabit(user, "Rule habit");

    const beforeV2 = await writeLog(user, habit.id, "2026-12-19", 1);
    expect(summaryOf(beforeV2.resolve, habit.id, "2026-12-19")).toMatchObject({
      outcome: "awarded",
      amount: 10,
    });

    await db.insert(resolveRuleVersions).values({
      version: 2,
      pointsPerQualifyingDay: 20,
      effectiveFromDate: "2026-12-20",
      isActive: true,
    });

    const underV2 = await writeLog(user, habit.id, "2026-12-20", 1);
    expect(summaryOf(underV2.resolve, habit.id, "2026-12-20")).toMatchObject({
      outcome: "awarded",
      amount: 20,
    });

    const versions = await resolveRepository.listRuleVersions();
    expect(versions.map((row) => row.version)).toEqual([2, 1]);
    expect(versions.find((row) => row.version === 1)?.effectiveFromDate).toBe(RULE_LAUNCH);
    expect(versions.find((row) => row.version === 2)).toMatchObject({
      pointsPerQualifyingDay: 20,
      effectiveFromDate: "2026-12-20",
    });

    const transactions = await resolveRepository.listTransactions(user);
    expect(transactions.find((tx) => tx.habitDate === "2026-12-19")).toMatchObject({
      amountResolve: 10,
      ruleVersion: 1,
    });
    expect(transactions.find((tx) => tx.habitDate === "2026-12-20")).toMatchObject({
      amountResolve: 20,
      ruleVersion: 2,
    });
    expect(await walletOf(user)).toMatchObject({ availableBalance: 30, lifetimeEarned: 30 });
  });
});
