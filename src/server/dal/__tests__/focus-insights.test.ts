import { beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  connection: null as Awaited<ReturnType<typeof import("@/server/db/client")["createDbConnection"]>> | null,
}));

vi.mock("@/server/db", async () => {
  const nodeFs = await import("node:fs");
  const nodePath = await import("node:path");
  const { createDbConnection } = await import("@/server/db/client");

  const connection = createDbConnection({ url: ":memory:" });
  const migrationsDir = nodePath.resolve(process.cwd(), "drizzle");
  const migrations = nodeFs.readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
  for (const migration of migrations) {
    const sql = nodeFs.readFileSync(nodePath.join(migrationsDir, migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (!trimmed || trimmed.includes("ALTER COLUMN")) continue;
      await connection.client.execute(trimmed);
    }
  }
  await connection.enableForeignKeys();
  testState.connection = connection;
  return { db: connection.db, dbConnection: connection, libsqlClient: connection.client, createDbConnection };
});

import { workspaceBackupSchema } from "@/domain/backup";
import { habitDayStatus, scheduledOpportunitiesForRange, summarizeOpportunities } from "@/domain/schedule";
import { focusRepository } from "@/server/dal/focus-repository";
import { insightsRepository } from "@/server/dal/insights-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { goalRepository } from "@/server/dal/goal-repository";
import { journalRepository } from "@/server/dal/journal-repository";
import { dailyReflections, partnerReports, pushSubscriptions, quoteFavorites, quotes, readingBooks, readingNotes, readingSessions, users } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "@/server/dal/errors";

const userA = "focus-user-a";
const userB = "focus-user-b";

beforeAll(async () => {
  const db = testState.connection!.db;
  const now = new Date();
  await db.insert(users).values([
    { id: userA, name: "A", email: "fa@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
    { id: userB, name: "B", email: "fb@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
  ]);
});

describe("focus sessions", () => {
  it("starts, pauses, resumes, completes and tracks elapsed time", async () => {
    const t0 = new Date("2026-12-07T10:00:00.000Z");
    const t1 = new Date("2026-12-07T10:25:00.000Z");
    const t2 = new Date("2026-12-07T10:30:00.000Z");
    const t3 = new Date("2026-12-07T10:50:00.000Z");

    const s = await focusRepository.start(userA, { kind: "focus", label: "Deep work" }, t0);
    expect(s.status).toBe("running");

    const paused = await focusRepository.applyAction(userA, s.id, "pause", null, t1);
    expect(paused.status).toBe("paused");
    expect(paused.durationSeconds).toBe(25 * 60);

    const resumed = await focusRepository.applyAction(userA, s.id, "resume", null, t2);
    expect(resumed.status).toBe("running");

    const done = await focusRepository.applyAction(userA, s.id, "complete", "done", t3);
    expect(done.status).toBe("completed");
    expect(done.durationSeconds).toBe(25 * 60 + 20 * 60);
    expect(done.note).toBe("done");
    expect(done.endedAt).toBeTruthy();
  });

  it("logs a timer-habit check-in when a linked session reaches the target, and only then", async () => {
    const timerHabit = await workspaceRepository.createHabit(userA, {
      name: "Meditate QA", category: "health", color: "#237140", order: 90, isActive: true,
      kind: "timer", targetDurationSeconds: 120,
      schedule: { cadence: "daily", weekdays: [], timesPerDay: 1, dayStartMinute: 0, effectiveFrom: "2026-12-01", anchorDate: "2026-12-01", timezone: "UTC", targetDurationSeconds: 120 },
    });
    const t0 = new Date("2026-12-07T14:00:00.000Z");
    const short = await focusRepository.start(userA, { kind: "focus", linkedEntityType: "habit", linkedEntityId: timerHabit.id }, t0);
    await focusRepository.applyAction(userA, short.id, "complete", null, new Date("2026-12-07T14:01:00.000Z"));
    let logs = (await workspaceRepository.listLogs(userA, "2026-12")).filter((log) => log.habitId === timerHabit.id);
    expect(logs.some((log) => log.date === "2026-12-07" && log.status === 1)).toBe(false);

    const full = await focusRepository.start(userA, { kind: "focus", label: "Meditate", linkedEntityType: "habit", linkedEntityId: timerHabit.id }, t0);
    await focusRepository.applyAction(userA, full.id, "complete", null, new Date("2026-12-07T14:02:00.000Z"));
    logs = (await workspaceRepository.listLogs(userA, "2026-12")).filter((log) => log.habitId === timerHabit.id);
    const logged = logs.find((log) => log.date === "2026-12-07");
    expect(logged?.status).toBe(1);
    expect(logged?.value).toBe(120);
    expect(logged?.source).toBe("timer");

    const plainHabit = await workspaceRepository.createHabit(userA, {
      name: "Plain QA", category: "health", color: "#237140", order: 91, isActive: true, kind: "check_in",
      schedule: { cadence: "daily", weekdays: [], timesPerDay: 1, dayStartMinute: 0, effectiveFrom: "2026-12-01", anchorDate: "2026-12-01", timezone: "UTC" },
    });
    const plain = await focusRepository.start(userA, { kind: "focus", linkedEntityType: "habit", linkedEntityId: plainHabit.id }, t0);
    await focusRepository.applyAction(userA, plain.id, "complete", null, new Date("2026-12-07T14:10:00.000Z"));
    const plainLogs = (await workspaceRepository.listLogs(userA, "2026-12")).filter((log) => log.habitId === plainHabit.id);
    expect(plainLogs).toEqual([expect.objectContaining({ date: "2026-12-07", status: 1, source: "focus" })]);
  });

  it("logs a daily check-in for a completed focus session linked to a check-in habit", async () => {
    const habit = await workspaceRepository.createHabit(userA, {
      name: "Pray and Meditate", category: "mindset", color: "#237140", order: 92, isActive: true,
      kind: "check_in",
      schedule: { cadence: "daily", weekdays: [], timesPerDay: 1, dayStartMinute: 0, effectiveFrom: "2026-12-01", anchorDate: "2026-12-01", timezone: "UTC" },
    });
    const t0 = new Date("2026-12-07T15:00:00.000Z");
    const session = await focusRepository.start(userA, { kind: "focus", label: "Pray and Meditate", linkedEntityType: "habit", linkedEntityId: habit.id }, t0);
    await focusRepository.applyAction(userA, session.id, "complete", null, new Date("2026-12-07T15:10:00.000Z"));

    let logs = (await workspaceRepository.listLogs(userA, "2026-12")).filter((log) => log.habitId === habit.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ date: "2026-12-07", occurrence: 1, status: 1, source: "focus" });

    const schedules = await workspaceRepository.listSchedules(userA);
    const opportunities = scheduledOpportunitiesForRange(schedules, [], "2026-12-07", "2026-12-07", habit.id);
    expect(habitDayStatus(opportunities.map((item) => item.occurrence), logs)).toBe(1);
    expect(summarizeOpportunities(logs, opportunities).completionRate).toBe(1);

    // Completing a second linked session the same day keeps one completed cell.
    const second = await focusRepository.start(userA, { kind: "focus", linkedEntityType: "habit", linkedEntityId: habit.id }, new Date("2026-12-07T15:20:00.000Z"));
    await focusRepository.applyAction(userA, second.id, "complete", null, new Date("2026-12-07T15:30:00.000Z"));
    logs = (await workspaceRepository.listLogs(userA, "2026-12")).filter((log) => log.habitId === habit.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]?.status).toBe(1);
  });

  it("keeps an existing manual check-in when a linked focus session completes the same day", async () => {
    const habit = await workspaceRepository.createHabit(userA, {
      name: "Manual Pray", category: "mindset", color: "#237140", order: 93, isActive: true,
      kind: "check_in",
      schedule: { cadence: "daily", weekdays: [], timesPerDay: 1, dayStartMinute: 0, effectiveFrom: "2026-12-01", anchorDate: "2026-12-01", timezone: "UTC" },
    });
    await workspaceRepository.upsertLogs(userA, [{
      habitId: habit.id, date: "2026-12-07", occurrence: 1, status: 1, note: "Done by hand", updatedAt: "2026-12-07T08:00:00.000Z",
    }]);
    const session = await focusRepository.start(userA, { kind: "focus", linkedEntityType: "habit", linkedEntityId: habit.id }, new Date("2026-12-07T15:00:00.000Z"));
    await focusRepository.applyAction(userA, session.id, "complete", null, new Date("2026-12-07T15:05:00.000Z"));
    const logs = (await workspaceRepository.listLogs(userA, "2026-12")).filter((log) => log.habitId === habit.id && log.date === "2026-12-07");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ status: 1, note: "Done by hand" });
  });

  it("does not log an unlinked check-in habit or a linked count habit on session completion", async () => {
    const unlinked = await workspaceRepository.createHabit(userA, {
      name: "Unlinked QA", category: "mindset", color: "#237140", order: 94, isActive: true, kind: "check_in",
      schedule: { cadence: "daily", weekdays: [], timesPerDay: 1, dayStartMinute: 0, effectiveFrom: "2026-12-01", anchorDate: "2026-12-01", timezone: "UTC" },
    });
    const count = await workspaceRepository.createHabit(userA, {
      name: "Count QA", category: "mindset", color: "#237140", order: 95, isActive: true, kind: "count", targetValue: 5, unit: "pages",
      schedule: { cadence: "daily", weekdays: [], timesPerDay: 1, dayStartMinute: 0, effectiveFrom: "2026-12-01", anchorDate: "2026-12-01", timezone: "UTC", targetValue: 5, unit: "pages" },
    });
    const session = await focusRepository.start(userA, { kind: "focus", linkedEntityType: "habit", linkedEntityId: count.id }, new Date("2026-12-07T16:00:00.000Z"));
    await focusRepository.applyAction(userA, session.id, "complete", null, new Date("2026-12-07T16:05:00.000Z"));
    const allLogs = await workspaceRepository.listLogs(userA, "2026-12");
    expect(allLogs.filter((log) => log.habitId === unlinked.id || log.habitId === count.id)).toHaveLength(0);
  });

  it("prevents multiple active sessions and invalid transitions", async () => {
    const now = new Date("2026-12-07T11:00:00.000Z");
    const a = await focusRepository.start(userA, { kind: "focus" }, now);
    await expect(focusRepository.start(userA, { kind: "focus" }, now)).rejects.toBeInstanceOf(ValidationError);
    await expect(focusRepository.applyAction(userA, a.id, "resume", null, now)).rejects.toBeInstanceOf(ValidationError); // already running
    await focusRepository.applyAction(userA, a.id, "cancel", null, new Date("2026-12-07T11:10:00.000Z"));
    await expect(focusRepository.applyAction(userA, a.id, "pause", null, now)).rejects.toBeInstanceOf(ValidationError); // cancelled
  });

  it("enforces ownership and safe link validation", async () => {
    const now = new Date("2026-12-07T12:00:00.000Z");
    const goalB = await goalRepository.create(userB, { title: "B goal" });
    await expect(focusRepository.start(userA, { kind: "focus", linkedEntityType: "goal", linkedEntityId: goalB.id }, now)).rejects.toBeInstanceOf(ValidationError);

    const s = await focusRepository.start(userA, { kind: "focus" }, now);
    await expect(focusRepository.applyAction(userB, s.id, "complete", null, now)).rejects.toBeInstanceOf(NotFoundError);
    await focusRepository.applyAction(userA, s.id, "cancel", null, new Date("2026-12-07T12:05:00.000Z"));
  });

  it("round-trips focus sessions in backup/restore and preserves remapped goal links", async () => {
    const goal = await goalRepository.create(userA, { title: "Focus goal" });
    const t0 = new Date("2026-12-07T13:00:00.000Z");
    const s = await focusRepository.start(userA, { kind: "focus", label: "Linked", linkedEntityType: "goal", linkedEntityId: goal.id }, t0);
    await focusRepository.applyAction(userA, s.id, "complete", "ok", new Date("2026-12-07T13:30:00.000Z"));

    const backup = await workspaceRepository.getWorkspaceBackup(userA);
    expect((backup.focusSessions ?? []).some((x) => x.id === s.id)).toBe(true);

    const empty = { ...backup, focusSessions: [] };
    await workspaceRepository.restoreWorkspace(userA, workspaceBackupSchema.parse(empty));
    expect((await focusRepository.list(userA)).filter((x) => x.label === "Linked")).toHaveLength(0);

    await workspaceRepository.restoreWorkspace(userA, workspaceBackupSchema.parse(backup));
    const restored = (await focusRepository.list(userA)).find((x) => x.label === "Linked");
    expect(restored).toBeTruthy();
    expect(restored!.id).not.toBe(s.id);
    expect(restored!.linkedEntityType).toBe("goal");
    expect(restored!.linkedEntityId).not.toBe(goal.id); // remapped
  });
});

describe("insights", () => {
  it("returns independent indicators with no aggregate score and handles empty/partial data", async () => {
    await journalRepository.create(userA, { entryDate: "2026-12-07", body: "journal for insights" });
    const insights = await insightsRepository.get(userA, new Date("2026-12-07T12:00:00.000Z"));
    expect(insights).not.toHaveProperty("score");
    expect(insights).not.toHaveProperty("lifeScore");
    expect(insights.range.from).toBe("2026-11-08");
    expect(insights.range.to).toBe("2026-12-07");
    expect(insights.productivity).toHaveProperty("completedInRange");
    expect(insights.habitConsistency.definition).toContain("authoritative");
    expect(insights.finance).toEqual({ state: "no-accounts" });
    expect(insights.personalDevelopment.journalEntriesInRange).toBeGreaterThanOrEqual(1);
    // insufficient-data/nullable states are represented, not fake percentages
    expect(insights.habitConsistency.completionRatePercent === null || typeof insights.habitConsistency.completionRatePercent === "number").toBe(true);
  });
});

describe("account deletion erasure", () => {
  it("removes cascade-reliant tables explicitly (reflections, partner reports, reading, favorites, push)", async () => {
    const db = testState.connection!.db;
    const userC = "focus-user-c";
    const now = new Date();
    await db.insert(users).values({ id: userC, name: "C", email: "fc@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now });
    await db.insert(dailyReflections).values({ userId: userC, date: "2026-12-07", itemId: "daily-reflection-v2", phase: "saved", note: "private reflection" });
    await db.insert(partnerReports).values({
      id: "test-report-del", ownerUserId: userC, recipientUserId: userB, weekStart: "2026-12-07",
      payload: { version: 1, entries: [{ grantId: "g1", fields: [{ field: "name", label: "Habit name", value: "Secret habit" }] }] },
    });
    await db.insert(readingBooks).values({ id: "test-book-del", userId: userC, title: "T", author: "A", totalPages: 100 });
    await db.insert(readingSessions).values({ id: "test-session-del", userId: userC, bookId: "test-book-del", date: "2026-12-07", startPage: 1, endPage: 5, pagesRead: 4, minutes: 10 });
    await db.insert(readingNotes).values({ id: "test-note-del", userId: userC, bookId: "test-book-del", date: "2026-12-07", page: 3, body: "private reading note" });
    const [quote] = await db.insert(quotes).values({ text: "Q", author: "A", textHash: "hash-del", sourceUrl: "https://example.test/q", license: "CC0", attribution: "QuoteSlate" }).returning();
    await db.insert(quoteFavorites).values({ userId: userC, quoteId: quote!.id });
    await db.insert(pushSubscriptions).values({ userId: userC, endpoint: "https://push.example/del", keys: { p256dh: "x", auth: "y" } });

    await workspaceRepository.deleteAccount(userC, "fc@example.test");

    const { eq, or } = await import("drizzle-orm");
    expect((await db.select().from(dailyReflections).where(eq(dailyReflections.userId, userC))).length).toBe(0);
    expect((await db.select().from(partnerReports).where(or(eq(partnerReports.ownerUserId, userC), eq(partnerReports.recipientUserId, userC)))).length).toBe(0);
    expect((await db.select().from(readingBooks).where(eq(readingBooks.userId, userC))).length).toBe(0);
    expect((await db.select().from(readingSessions).where(eq(readingSessions.userId, userC))).length).toBe(0);
    expect((await db.select().from(readingNotes).where(eq(readingNotes.userId, userC))).length).toBe(0);
    expect((await db.select().from(quoteFavorites).where(eq(quoteFavorites.userId, userC))).length).toBe(0);
    expect((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userC))).length).toBe(0);
  });
});
