import { beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  connection: null as Awaited<
    ReturnType<typeof import("@/server/db/client")["createDbConnection"]>
  > | null,
}));

vi.mock("@/server/db", async () => {
  const nodeFs = await import("node:fs");
  const nodePath = await import("node:path");
  const { createDbConnection } = await import("@/server/db/client");

  const connection = createDbConnection({ url: ":memory:" });
  const migrationsDir = nodePath.resolve(process.cwd(), "drizzle");
  const migrations = nodeFs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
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
  return {
    db: connection.db,
    dbConnection: connection,
    libsqlClient: connection.client,
    createDbConnection,
  };
});

import { and, eq } from "drizzle-orm";
import {
  habits,
  habitLogs,
  journalEntries,
  journalEntryVersions,
  journalSettings,
  journalStreakFreezes,
  users,
  weeklyReviews,
} from "@/server/db/schema";
import { journalRepository, invalidateJournalInsightsCache } from "@/server/dal/journal-repository";
import {
  NotFoundError,
  ValidationError,
  VersionConflictError,
} from "@/server/dal/errors";

const DAY_MS = 86_400_000;
const userIds = [
  "repo-main-a",
  "repo-main-b",
  "repo-locked-a",
  "repo-export-a",
  "repo-archive-a",
  "repo-archive-draft",
  "repo-summary-a",
  "repo-snapshot-a",
  "repo-insights-a",
  "repo-settings-a",
  "repo-prompts-a",
  "repo-prompts-b",
  "repo-iso-a",
  "repo-iso-b",
  "repo-draft-a",
  "repo-draft-b",
  "repo-draft-c",
  "repo-draft-publish",
  "repo-draft-occ",
  "repo-sealed-list-a",
  "repo-sealed-list-b",
  "repo-reschedule-a",
  "repo-reschedule-b",
  "repo-sealed-guard-a",
  "repo-sealed-audit-a",
  "repo-sealed-audit-weekly",
  "repo-weekly-import-a",
  "repo-weekly-import-b",
  "repo-weekly-import-c",
];

beforeAll(async () => {
  const db = testState.connection!.db;
  const now = new Date();
  await db.insert(users).values(
    userIds.map((id) => ({
      id,
      name: id,
      email: `${id}@example.test`,
      emailVerified: false,
      image: null,
      timezone: "UTC",
      createdAt: now,
      updatedAt: now,
    })),
  );
});

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

describe("journal repository lifecycle and versioning", () => {  it("creates, updates, versions, restores, soft-deletes, and hard-deletes with user scoping", async () => {
    const user = "repo-main-a";
    const other = "repo-main-b";
    const created = await journalRepository.create(user, {
      entryDate: "2026-03-10",
      body: "First **entry**",
      tags: ["Work", "#next"],
      feelings: ["calm"],
      energy: 4,
      influences: ["work"],
      isStarred: true,
    });
    expect(created).toMatchObject({
      body: "First **entry**",
      bodyPlain: "First entry",
      wordCount: 2,
      feelings: ["calm"],
      feeling: "calm",
      energy: 4,
      influences: ["work"],
      isStarred: true,
      tags: ["work", "next"],
      version: 1,
      isLocked: false,
      preview: "First entry",
    });

    const otherEntry = await journalRepository.create(other, {
      entryDate: "2026-03-10",
      body: "Other user's entry",
    });
    expect((await journalRepository.list(user)).map((entry) => entry.id)).toEqual([
      created.id,
    ]);
    await expect(journalRepository.get(other, created.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      journalRepository.update(other, created.id, { body: "hacked" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(journalRepository.delete(other, created.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(journalRepository.get(other, otherEntry.id)).resolves.toMatchObject({
      id: otherEntry.id,
    });

    const updated = await journalRepository.update(user, created.id, {
      version: 1,
      title: "Titled entry",
      body: "Updated body",
      feelings: ["grateful", "calm"],
      tags: ["Idea"],
    });
    expect(updated).toMatchObject({
      title: "Titled entry",
      body: "Updated body",
      bodyPlain: "Updated body",
      feelings: ["calm", "grateful"],
      feeling: "calm",
      tags: ["idea"],
      version: 2,
    });

    const conflict = await journalRepository
      .update(user, created.id, { version: 1, body: "stale" })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(VersionConflictError);
    expect((conflict as VersionConflictError).serverEntry).toMatchObject({
      id: created.id,
      body: "Updated body",
    });

    const details = await journalRepository.getWithDetails(user, created.id);
    expect(details.versions.length).toBeGreaterThanOrEqual(2);
    const firstVersion = [...details.versions].sort(
      (a, b) => a.version - b.version,
    )[0]!;
    const restoredVersion = await journalRepository.restoreVersion(
      user,
      created.id,
      firstVersion.id,
    );
    expect(restoredVersion.body).toBe("First **entry**");
    expect(restoredVersion.version).toBe(3);
    await expect(
      journalRepository.restoreVersion(other, created.id, firstVersion.id),
    ).rejects.toBeInstanceOf(NotFoundError);

    await journalRepository.delete(user, created.id);
    expect(
      (await journalRepository.list(user)).some((entry) => entry.id === created.id),
    ).toBe(false);
    expect(
      (await journalRepository.list(user, { trash: true })).some(
        (entry) => entry.id === created.id,
      ),
    ).toBe(true);
    await expect(journalRepository.get(user, created.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const restored = await journalRepository.restore(user, created.id);
    expect(restored.deletedAt).toBeNull();
    expect(
      (await journalRepository.list(user)).some((entry) => entry.id === created.id),
    ).toBe(true);

    await expect(
      journalRepository.hardDelete(user, created.id),
    ).rejects.toBeInstanceOf(ValidationError);
    await journalRepository.delete(user, created.id);
    await journalRepository.hardDelete(user, created.id);
    await expect(journalRepository.get(user, created.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("locked letters and redaction", () => {
  it("never exposes locked bodies from any repository surface or search", async () => {
    const user = "repo-locked-a";
    const unlockIso = "2030-01-01T00:00:00.000Z";
    const locked = await journalRepository.create(user, {
      entryDate: "2026-03-11",
      title: "Locked title",
      body: "secret locked content",
      tags: ["letter"],
      feelings: ["anxious"],
      energy: 2,
      unlockAt: unlockIso,
    });
    const unlocked = await journalRepository.create(user, {
      entryDate: "2026-03-12",
      body: "visible unlocked content",
      tags: ["letter"],
    });
    const expired = await journalRepository.create(user, {
      entryDate: "2026-03-13",
      body: "expired letter body",
      unlockAt: "2020-01-01T00:00:00.000Z",
    });
    expect(expired.isLocked).toBe(false);
    expect(expired.body).toBe("expired letter body");

    expect(locked).toMatchObject({
      isLocked: true,
      unlockAt: unlockIso,
      title: "Locked title",
      body: "",
      bodyPlain: "",
      preview: "",
    });

    const list = await journalRepository.list(user);
    expect(list.find((entry) => entry.id === locked.id)).toMatchObject({
      body: "",
      bodyPlain: "",
      preview: "",
      isLocked: true,
    });
    const secretSearch = await journalRepository.list(user, { q: "secret" });
    expect(secretSearch.some((entry) => entry.id === locked.id)).toBe(false);
    const titleSearch = await journalRepository.list(user, { q: "Locked title" });
    expect(titleSearch.some((entry) => entry.id === locked.id)).toBe(true);

    expect(await journalRepository.get(user, locked.id)).toMatchObject({
      body: "",
      bodyPlain: "",
      preview: "",
      isLocked: true,
    });
    const details = await journalRepository.getWithDetails(user, locked.id);
    expect(details.versions.length).toBeGreaterThan(0);
    expect(details.versions.every((version) => version.body === "")).toBe(true);
    expect(JSON.stringify(details)).not.toContain("secret locked content");

    const conflict = await journalRepository
      .update(user, locked.id, { version: 999, body: "replacement" })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(VersionConflictError);
    expect((conflict as VersionConflictError).serverEntry).toMatchObject({
      body: "",
      bodyPlain: "",
      isLocked: true,
    });

    const archive = await journalRepository.listArchive(user, {});
    const lockedPreview = archive.items.find((item) => item.id === locked.id)!;
    expect(lockedPreview).toMatchObject({
      preview: "",
      isLocked: true,
      unlockAt: unlockIso,
    });
    expect("body" in lockedPreview).toBe(false);
    const archiveSecret = await journalRepository.listArchive(user, { q: "secret" });
    expect(archiveSecret.items.some((item) => item.id === locked.id)).toBe(false);
    const archiveTitle = await journalRepository.listArchive(user, {
      q: "Locked title",
    });
    expect(archiveTitle.items.some((item) => item.id === locked.id)).toBe(true);
    const hiddenLocked = await journalRepository.listArchive(user, {
      includeLocked: false,
    });
    expect(hiddenLocked.items.some((item) => item.id === locked.id)).toBe(false);
    expect(hiddenLocked.items.some((item) => item.id === unlocked.id)).toBe(true);

    const exported = await journalRepository.exportEntries(
      user,
      new Date("2026-06-01T12:00:00.000Z"),
    );
    expect(exported.excludedLockedCount).toBe(1);
    expect(exported.entryCount).toBe(2);
    expect(exported.filename).toBe("ethos-journal-2026-06-01.md");
    expect(exported.mimeType).toBe("text/markdown; charset=utf-8");
    expect(exported.content).not.toContain("secret locked content");
    expect(exported.content).not.toContain("Locked title");
    expect(exported.content).toContain("visible unlocked content");
    expect(exported.content).toContain("expired letter body");
  });

  it("exports drafts with labels and lists sealed letters without bodies", async () => {
    const user = "repo-export-a";
    const unlockIso = "2030-01-01T00:00:00.000Z";
    const sealed = await journalRepository.create(user, {
      entryDate: "2026-03-11",
      title: "Sealed export title",
      body: "EXPORT_SEALED_SENTINEL",
      unlockAt: unlockIso,
    });
    const draft = await journalRepository.create(user, {
      entryDate: "2026-03-12",
      title: "Draft export title",
      body: "Draft export body",
      isDraft: true,
    });
    await journalRepository.create(user, {
      entryDate: "2026-03-13",
      title: "Published export title",
      body: "Published export body",
    });

    const exported = await journalRepository.exportEntries(
      user,
      new Date("2026-06-01T12:00:00.000Z"),
    );
    expect(exported.entryCount).toBe(2);
    expect(exported.excludedLockedCount).toBe(1);
    expect(exported.excludedSealedLetters).toEqual([
      {
        id: sealed.id,
        title: "Sealed export title",
        entryDate: "2026-03-11",
        unlockAt: unlockIso,
      },
    ]);
    expect(Object.keys(exported.excludedSealedLetters[0]!).sort()).toEqual([
      "entryDate",
      "id",
      "title",
      "unlockAt",
    ]);
    expect(JSON.stringify(exported)).not.toContain("EXPORT_SEALED_SENTINEL");
    expect(exported.content).toContain("Draft export title");
    expect(exported.content).toContain("Draft export body");
    expect(exported.content).toContain("Status: Draft");
    expect(exported.content).toContain("Published export title");
    expect(exported.content).toContain("Published export body");
    expect(exported.content).toContain("Status: Published");
    expect(exported.content).not.toContain("Sealed export title");
    expect(draft.isDraft).toBe(true);
  });
});

describe("journal archive", () => {
  it("caps previews at 20 per page, paginates by cursor, filters, and excludes full bodies", async () => {
    const user = "repo-archive-a";
    const now = new Date("2026-05-01T12:00:00.000Z");
    for (let day = 1; day <= 22; day += 1) {
      await journalRepository.create(user, {
        entryDate: dateKey(2026, 4, day),
        title: day === 22 ? "Needle title" : null,
        body: `Entry ${day} word`,
        feelings: day % 2 === 0 ? ["calm"] : ["tired"],
        tags: day % 3 === 0 ? ["alpha"] : ["beta"],
        energy: (day % 5) + 1,
        isStarred: day === 21,
      });
    }
    const trashed = await journalRepository.create(user, {
      entryDate: "2026-04-23",
      body: "Trash entry",
      tags: ["trash"],
    });
    await journalRepository.delete(user, trashed.id);

    const firstPage = await journalRepository.listArchive(user, { limit: 50 }, now);
    expect(firstPage.totalMatching).toBe(22);
    expect(firstPage.draftCount).toBe(0);
    expect(firstPage.items).toHaveLength(20);
    expect(firstPage.nextCursor).toBeTruthy();
    expect(firstPage.items[0]?.entryDate).toBe("2026-04-22");
    expect(firstPage.items.every((item) => !("body" in item))).toBe(true);
    expect(firstPage.items.every((item) => !("bodyPlain" in item))).toBe(true);

    const secondPage = await journalRepository.listArchive(
      user,
      { limit: 50, cursor: firstPage.nextCursor ?? undefined },
      now,
    );
    expect(secondPage.items).toHaveLength(2);
    expect(secondPage.nextCursor).toBeNull();
    const combinedIds = new Set([
      ...firstPage.items.map((item) => item.id),
      ...secondPage.items.map((item) => item.id),
    ]);
    expect(combinedIds.size).toBe(22);

    expect((await journalRepository.listArchive(user, { q: "Entry 22" }, now)).totalMatching).toBe(1);
    expect((await journalRepository.listArchive(user, { q: "Needle" }, now)).totalMatching).toBe(1);
    expect((await journalRepository.listArchive(user, { starred: true }, now)).totalMatching).toBe(1);
    expect((await journalRepository.listArchive(user, { feelings: ["calm"] }, now)).totalMatching).toBe(11);
    expect((await journalRepository.listArchive(user, { tags: ["alpha"] }, now)).totalMatching).toBe(7);
    expect((await journalRepository.listArchive(user, { month: "2026-04" }, now)).totalMatching).toBe(22);
    expect((await journalRepository.listArchive(user, { date: "2026-04-22" }, now)).totalMatching).toBe(1);
    const trash = await journalRepository.listArchive(user, { trash: true }, now);
    expect(trash.totalMatching).toBe(1);
    expect(trash.items[0]?.entryDate).toBe("2026-04-23");

    const facets = firstPage.facets;
    expect(facets.tags).toEqual([
      { tag: "beta", count: 15 },
      { tag: "alpha", count: 7 },
    ]);
    expect(facets.feelings).toEqual([
      { feeling: "calm", count: 11 },
      { feeling: "tired", count: 11 },
    ]);
    expect(facets.years).toEqual([2026]);
  });

  it("counts published entries and drafts separately while keeping drafts listed and searchable", async () => {
    const user = "repo-archive-draft";
    const now = new Date("2026-06-01T12:00:00.000Z");
    await journalRepository.create(user, {
      entryDate: "2026-05-01",
      title: "Shared title",
      body: "Alpha published body",
      feelings: ["calm"],
      tags: ["alpha"],
    });
    await journalRepository.create(user, {
      entryDate: "2026-05-02",
      title: "Shared title",
      body: "Alpha draft body",
      feelings: ["anxious"],
      tags: ["beta"],
      isDraft: true,
    });

    const all = await journalRepository.listArchive(user, { limit: 50 }, now);
    expect(all.totalMatching).toBe(1);
    expect(all.draftCount).toBe(1);
    expect(all.items).toHaveLength(2);
    expect(all.items.some((item) => item.isDraft === true)).toBe(true);
    expect(all.items.some((item) => item.isDraft !== true)).toBe(true);
    expect(all.facets.tags).toEqual([{ tag: "alpha", count: 1 }]);
    expect(all.facets.feelings).toEqual([{ feeling: "calm", count: 1 }]);
    expect(all.facets.years).toEqual([2026]);

    const sharedTitle = await journalRepository.listArchive(user, { q: "Shared title" }, now);
    expect(sharedTitle.totalMatching).toBe(1);
    expect(sharedTitle.draftCount).toBe(1);
    expect(sharedTitle.items).toHaveLength(2);
    expect(sharedTitle.facets.tags).toEqual([{ tag: "alpha", count: 1 }]);

    const draftOnly = await journalRepository.listArchive(user, { q: "Alpha draft" }, now);
    expect(draftOnly.totalMatching).toBe(0);
    expect(draftOnly.draftCount).toBe(1);
    expect(draftOnly.items).toHaveLength(1);
    expect(draftOnly.items[0]?.isDraft).toBe(true);
    expect(draftOnly.facets.tags).toEqual([]);
    expect(draftOnly.facets.years).toEqual([]);

    const publishedOnly = await journalRepository.listArchive(user, {
      q: "Alpha published",
    }, now);
    expect(publishedOnly.totalMatching).toBe(1);
    expect(publishedOnly.draftCount).toBe(0);
    expect(publishedOnly.items).toHaveLength(1);
    expect(publishedOnly.items[0]?.isDraft).not.toBe(true);
  });
});

describe("journal summary, streaks, and reads", () => {
  it("aggregates a year, persists auto-freezes idempotently, and excludes drafts/deleted", async () => {
    const user = "repo-summary-a";
    const now = new Date("2026-03-12T12:00:00.000Z");
    await journalRepository.create(user, {
      entryDate: "2026-03-08",
      body: "Day eight",
      feelings: ["calm"],
      energy: 4,
    });
    await journalRepository.create(user, {
      entryDate: "2026-03-12",
      body: "Day twelve",
      feelings: ["grateful", "calm"],
      energy: 2,
      tags: ["alpha"],
    });
    const lastYear = await journalRepository.create(user, {
      entryDate: "2025-03-12",
      body: "Last year note",
      feelings: ["hopeful"],
      energy: 3,
    });
    await journalRepository.create(user, {
      entryDate: "2026-03-13",
      body: "Draft body",
      feelings: ["anxious"],
      isDraft: true,
    });
    const deleted = await journalRepository.create(user, {
      entryDate: "2026-03-14",
      body: "Deleted body",
      feelings: ["anxious"],
    });
    await journalRepository.delete(user, deleted.id);

    const summary = await journalRepository.getYearSummary(user, 2026, now);
    expect(summary).toMatchObject({
      year: 2026,
      totalEntries: 2,
      totalWords: 4,
      activeDays: 2,
      currentStreak: 3,
      longestStreak: 3,
      averageEnergy: 3,
      freezesUsedThisMonth: 2,
      freezesRemaining: 0,
      recentFreezeNotice: "Streak freeze used on 2026-03-11.",
      availableYears: [2026, 2025],
    });
    expect(summary.topFeelings).toEqual([
      { feeling: "calm", count: 2 },
      { feeling: "grateful", count: 1 },
    ]);
    expect(summary.days).toHaveLength(365);
    expect(Buffer.byteLength(JSON.stringify(summary), "utf8")).toBeLessThan(30_000);
    expect(summary.days.find((day) => day.date === "2026-03-10")?.isFrozen).toBe(true);
    expect(summary.days.find((day) => day.date === "2026-03-11")?.isFrozen).toBe(true);
    expect(summary.days.find((day) => day.date === "2026-03-09")?.isFrozen).toBeUndefined();
    const march = summary.months.find((month) => month.month === "2026-03")!;
    expect(march).toMatchObject({
      entries: 2,
      words: 4,
      activeDays: 2,
      dominantFeeling: "calm",
      averageEnergy: 3,
      topTags: ["alpha"],
    });
    expect(summary.onThisDay).toMatchObject({
      id: lastYear.id,
      entryDate: "2025-03-12",
      preview: "Last year note",
      isLocked: false,
    });
    expect(summary.weeklyMood.map((week) => week.weekStart)).toEqual([
      "2026-03-02",
      "2026-03-09",
    ]);
    expect(JSON.stringify(summary)).not.toContain("Day eight");
    expect(JSON.stringify(summary)).not.toContain("Draft body");
    expect(JSON.stringify(summary)).not.toContain("Deleted body");

    const firstFreezeRows = await testState
      .connection!.db.select()
      .from(journalStreakFreezes)
      .where(eq(journalStreakFreezes.userId, user));
    expect(firstFreezeRows).toHaveLength(2);

    const secondSummary = await journalRepository.getYearSummary(user, 2026, now);
    expect(secondSummary.freezesUsedThisMonth).toBe(2);
    const secondFreezeRows = await testState
      .connection!.db.select()
      .from(journalStreakFreezes)
      .where(eq(journalStreakFreezes.userId, user));
    expect(secondFreezeRows).toHaveLength(2);
  });

  it("builds today snapshots without writing settings, freezes, or draft/deleted entries", async () => {
    const user = "repo-snapshot-a";
    const now = new Date("2026-03-12T12:00:00.000Z");
    await journalRepository.create(user, {
      entryDate: "2026-03-08",
      body: "Earlier day",
      feelings: ["calm"],
    });
    await journalRepository.create(user, {
      entryDate: "2026-03-12",
      body: "Today entry here",
      feelings: ["grateful"],
      energy: 4,
    });
    await journalRepository.create(user, {
      entryDate: "2026-03-12",
      body: "Draft entry",
      feelings: ["anxious"],
      isDraft: true,
    });
    const deleted = await journalRepository.create(user, {
      entryDate: "2026-03-12",
      body: "Deleted entry",
      feelings: ["tired"],
    });
    await journalRepository.delete(user, deleted.id);

    const snapshot = await journalRepository.getTodaySnapshot(
      user,
      "2026-03-12",
      now,
    );
    expect(snapshot).toMatchObject({
      date: "2026-03-12",
      hasEntry: true,
      entryCount: 1,
      wordCount: 3,
      energy: 4,
      currentStreak: 3,
      isLocked: false,
    });
    expect(snapshot.feelings).toEqual(["grateful"]);
    expect(snapshot.prompt).not.toBeNull();
    expect(snapshot.habits).toMatchObject({ total: 0, completed: 0 });
    expect(snapshot.focus).toMatchObject({ sessionCount: 0, totalMinutes: 0 });
    expect(snapshot.tasksCompleted?.count).toBe(0);
    expect(snapshot.goalsProgressed?.count).toBe(0);

    const db = testState.connection!.db;
    expect(
      await db.select().from(journalStreakFreezes).where(eq(journalStreakFreezes.userId, user)),
    ).toHaveLength(0);
    expect(
      await db.select().from(journalSettings).where(eq(journalSettings.userId, user)),
    ).toHaveLength(0);
  });
});

describe("journal insights, settings, and prompts", () => {
  it("generates deterministic insights, dismisses within a 30-day window, and prunes old dismissals", async () => {
    const user = "repo-insights-a";
    const now = new Date("2026-02-01T12:00:00.000Z");
    const db = testState.connection!.db;
    const [habit] = await db
      .insert(habits)
      .values({
        userId: user,
        name: "Morning walk",
        category: "health",
        kind: "check_in",
        color: "#22c55e",
        position: 0,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const habitId = habit!.id;
    const logValues = [];
    for (let day = 1; day <= 20; day += 1) {
      const date = dateKey(2026, 1, day);
      await journalRepository.create(user, {
        entryDate: date,
        body: `Entry ${day}`,
        feeling: day <= 10 ? "calm" : "anxious",
      });
      logValues.push({
        id: `${user}:${habitId}:${date}:1`,
        userId: user,
        habitId,
        date,
        status: day <= 10 ? 1 : 0,
        occurrence: 1,
        source: "manual" as const,
        createdAt: now,
        updatedAt: now,
      });
    }
    await db.insert(habitLogs).values(logValues);
    invalidateJournalInsightsCache(user);

    const insights = await journalRepository.getInsights(user, now);
    const insightId = `habit-mood:${habitId}`;
    expect(insights.map((insight) => insight.id)).toContain(insightId);

    await journalRepository.dismissInsight(
      user,
      "stale-insight",
      new Date(now.getTime() - 40 * DAY_MS),
    );
    await journalRepository.dismissInsight(user, insightId, now);
    const settings = await journalRepository.getSettings(user);
    expect(settings.dismissedInsights).toEqual({ [insightId]: now.getTime() });
    expect(
      (await journalRepository.getInsights(user, now)).some(
        (insight) => insight.id === insightId,
      ),
    ).toBe(false);
    expect(
      (
        await journalRepository.getInsights(
          user,
          new Date(now.getTime() + 31 * DAY_MS),
        )
      ).some((insight) => insight.id === insightId),
    ).toBe(true);
  });

  it("defaults and validates journal settings with clamping", async () => {
    const user = "repo-settings-a";
    const defaults = await journalRepository.getSettings(user);
    expect(defaults).toMatchObject({
      hasPin: false,
      lockTimeoutMinutes: 5,
      freezesPerMonth: 2,
      blurPreviews: false,
      reminderTime: null,
      reminderEnabled: false,
      timezone: null,
      shareStreakOnly: false,
      dismissedInsights: {},
    });

    const updated = await journalRepository.updateSettings(user, {
      lockTimeoutMinutes: 999,
      freezesPerMonth: 99,
      timezone: "America/New_York",
      reminderTime: "08:30",
      reminderEnabled: true,
      blurPreviews: true,
      shareStreakOnly: true,
    });
    expect(updated).toMatchObject({
      lockTimeoutMinutes: 240,
      freezesPerMonth: 10,
      timezone: "America/New_York",
      reminderTime: "08:30",
      reminderEnabled: true,
      blurPreviews: true,
      shareStreakOnly: true,
    });

    const clampedLow = await journalRepository.updateSettings(user, {
      lockTimeoutMinutes: -5,
      freezesPerMonth: -3,
      timezone: null,
      reminderTime: null,
    });
    expect(clampedLow).toMatchObject({
      lockTimeoutMinutes: 1,
      freezesPerMonth: 0,
      timezone: null,
      reminderTime: null,
    });

    await expect(
      journalRepository.updateSettings(user, { lockTimeoutMinutes: Number.NaN }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.updateSettings(user, { freezesPerMonth: Number.POSITIVE_INFINITY }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.updateSettings(user, { timezone: "Not/AZone" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.updateSettings(user, { reminderTime: "8:30" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("lists prompts and toggles pins per user, with pinned prompts driving today snapshots", async () => {
    const user = "repo-prompts-a";
    const other = "repo-prompts-b";
    const initial = await journalRepository.listPrompts(user);
    expect(initial.prompts).toHaveLength(40);
    expect(initial.pinnedPromptIds).toEqual([]);
    expect(initial.prompts.every((prompt) => prompt.pinned === false)).toBe(true);

    const pinned = await journalRepository.togglePinPrompt(user, "gratitude-1");
    expect(pinned.pinnedPromptIds).toEqual(["gratitude-1"]);
    expect(
      pinned.prompts.find((prompt) => prompt.id === "gratitude-1")?.pinned,
    ).toBe(true);
    expect((await journalRepository.listPrompts(other)).pinnedPromptIds).toEqual([]);

    const snapshot = await journalRepository.getTodaySnapshot(
      user,
      "2026-05-01",
      new Date("2026-05-01T12:00:00.000Z"),
    );
    expect(snapshot.prompt?.id).toBe("gratitude-1");

    const unpinned = await journalRepository.togglePinPrompt(user, "gratitude-1");
    expect(unpinned.pinnedPromptIds).toEqual([]);
    await expect(
      journalRepository.togglePinPrompt(user, "does-not-exist"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("cross-user repository isolation", () => {
  it("scopes every journal read and write to the requesting user", async () => {
    const owner = "repo-iso-a";
    const other = "repo-iso-b";
    const entry = await journalRepository.create(owner, {
      entryDate: "2026-06-10",
      title: "A title",
      body: "Private A body",
      tags: ["private"],
      feelings: ["calm"],
      energy: 3,
    });

    expect(await journalRepository.list(other)).toEqual([]);
    await expect(journalRepository.get(other, entry.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      journalRepository.update(other, entry.id, { body: "hacked" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      journalRepository.softDelete(other, entry.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      journalRepository.restore(other, entry.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      journalRepository.hardDelete(other, entry.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      journalRepository.getWithDetails(other, entry.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await journalRepository.listArchive(other)).items).toEqual([]);
    expect(
      (
        await journalRepository.getYearSummary(
          other,
          2026,
          new Date("2026-06-11T12:00:00.000Z"),
        )
      ).totalEntries,
    ).toBe(0);
    const snapshot = await journalRepository.getTodaySnapshot(
      other,
      "2026-06-10",
      new Date("2026-06-11T12:00:00.000Z"),
    );
    expect(snapshot.hasEntry).toBe(false);
    const exported = await journalRepository.exportEntries(
      other,
      new Date("2026-06-11T12:00:00.000Z"),
    );
    expect(exported.entryCount).toBe(0);
    expect(exported.content).not.toContain("Private A body");
  });
});

describe("sealed-letter sentinel audit", () => {
  it("keeps a sealed sentinel out of every repository surface while listing metadata only", async () => {
    const user = "repo-sealed-audit-a";
    const weeklyUser = "repo-sealed-audit-weekly";
    const sentinel = "SEALED_SENTINEL_9f3";
    const now = new Date("2026-03-12T12:00:00.000Z");
    const unlockIso = "2030-01-15T12:00:00.000Z";
    const db = testState.connection!.db;
    const assertNoSentinel = (value: unknown) => {
      expect(JSON.stringify(value)).not.toContain(sentinel);
    };

    const sealed = await journalRepository.create(user, {
      entryDate: "2026-03-12",
      title: "Distinct sealed title",
      body: `Body with ${sentinel} and matching words`,
      feelings: ["calm"],
      tags: ["letter"],
      energy: 3,
      unlockAt: unlockIso,
    });
    const sealedDraft = await journalRepository.create(user, {
      entryDate: "2026-03-12",
      title: "Distinct sealed draft title",
      body: `Draft body with ${sentinel}`,
      isDraft: true,
      unlockAt: unlockIso,
    });
    const olderSealed = await journalRepository.create(user, {
      entryDate: "2025-03-12",
      title: "Older sealed title",
      body: `Older body ${sentinel}`,
      unlockAt: unlockIso,
    });
    const visible = await journalRepository.create(user, {
      entryDate: "2026-03-12",
      title: "Visible title",
      body: "visible matching words",
      feelings: ["grateful"],
    });

    // Version snapshots really do contain the sentinel; only redacted reads are allowed.
    const versionRows = await db
      .select()
      .from(journalEntryVersions)
      .where(eq(journalEntryVersions.entryId, sealed.id));
    expect(versionRows.length).toBeGreaterThan(0);
    expect(versionRows.every((row) => row.body.includes(sentinel))).toBe(true);

    const sealedEntry = await journalRepository.get(user, sealed.id);
    assertNoSentinel(sealedEntry);
    expect(sealedEntry).toMatchObject({
      title: "Distinct sealed title",
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
      isLocked: true,
      isDraft: false,
    });
    const sealedDraftEntry = await journalRepository.get(user, sealedDraft.id);
    assertNoSentinel(sealedDraftEntry);
    expect(sealedDraftEntry).toMatchObject({
      title: "Distinct sealed draft title",
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
      isLocked: true,
      isDraft: true,
    });

    const all = await journalRepository.list(user);
    assertNoSentinel(all);
    expect(all.find((entry) => entry.id === sealed.id)).toMatchObject({
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
    });
    expect(all.find((entry) => entry.id === sealedDraft.id)).toMatchObject({
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
      isDraft: true,
    });
    const sealedBodySearch = await journalRepository.list(user, { q: sentinel });
    expect(
      sealedBodySearch.some((entry) =>
        [sealed.id, sealedDraft.id, olderSealed.id].includes(entry.id),
      ),
    ).toBe(false);
    assertNoSentinel(sealedBodySearch);
    const sealedTitleSearch = await journalRepository.list(user, {
      q: "Distinct sealed title",
    });
    assertNoSentinel(sealedTitleSearch);
    expect(sealedTitleSearch.some((entry) => entry.id === sealed.id)).toBe(true);
    const bodyWordSearch = await journalRepository.list(user, { q: "matching words" });
    expect(bodyWordSearch.some((entry) => entry.id === sealed.id)).toBe(false);

    const archive = await journalRepository.listArchive(user, {}, now);
    assertNoSentinel(archive);
    expect(archive.items.find((item) => item.id === sealed.id)).toMatchObject({
      preview: "",
      wordCount: 0,
      isLocked: true,
    });
    expect(archive.items.find((item) => item.id === sealedDraft.id)).toMatchObject({
      preview: "",
      wordCount: 0,
      isLocked: true,
      isDraft: true,
    });
    const archiveSentinel = await journalRepository.listArchive(
      user,
      { q: sentinel },
      now,
    );
    assertNoSentinel(archiveSentinel);
    expect(
      archiveSentinel.items.some((item) =>
        [sealed.id, sealedDraft.id, olderSealed.id].includes(item.id),
      ),
    ).toBe(false);
    const archiveTitle = await journalRepository.listArchive(
      user,
      { q: "Distinct sealed title" },
      now,
    );
    assertNoSentinel(archiveTitle);
    expect(archiveTitle.items.some((item) => item.id === sealed.id)).toBe(true);
    const archiveBodyWords = await journalRepository.listArchive(
      user,
      { q: "matching words" },
      now,
    );
    expect(archiveBodyWords.items.some((item) => item.id === sealed.id)).toBe(false);

    const details = await journalRepository.getWithDetails(user, sealed.id);
    assertNoSentinel(details);
    expect(details.versions.length).toBeGreaterThan(0);
    expect(details.versions.every((version) => version.body === "")).toBe(true);

    const versionId = details.versions[0]!.id;
    await expect(
      journalRepository.restoreVersion(user, sealed.id, versionId),
    ).rejects.toBeInstanceOf(ValidationError);
    const [afterRestoreAttempt] = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, sealed.id));
    expect(afterRestoreAttempt!.body).toContain(sentinel);
    expect(afterRestoreAttempt!.version).toBe(sealed.version);
    assertNoSentinel(await journalRepository.get(user, sealed.id));

    await expect(
      journalRepository.update(user, sealed.id, {
        version: sealed.version,
        body: "replacement",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealed.id, {
        version: sealed.version,
        isDraft: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealedDraft.id, {
        version: sealedDraft.version,
        isDraft: true,
        body: "replacement",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    const [afterUpdateAttempts] = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, sealed.id));
    expect(afterUpdateAttempts!.body).toContain(sentinel);
    expect(afterUpdateAttempts!.isDraft).toBe(false);

    const sealedLetters = await journalRepository.listSealedLetters(user, now);
    assertNoSentinel(sealedLetters);
    expect(sealedLetters.map((letter) => letter.id)).toEqual(
      expect.arrayContaining([sealed.id, sealedDraft.id, olderSealed.id]),
    );
    expect(sealedLetters.find((letter) => letter.id === sealedDraft.id)).toMatchObject({
      title: "Distinct sealed draft title",
      isDraft: true,
      unlockAt: unlockIso,
    });
    const dueLetters = await journalRepository.listDueLetters(user, now);
    assertNoSentinel(dueLetters);

    const exported = await journalRepository.exportEntries(user, now);
    assertNoSentinel(exported);
    expect(exported.entryCount).toBe(1);
    expect(exported.excludedLockedCount).toBe(3);
    expect(exported.excludedSealedLetters.map((letter) => letter.id).sort()).toEqual(
      [sealed.id, sealedDraft.id, olderSealed.id].sort(),
    );
    for (const letter of exported.excludedSealedLetters) {
      expect(Object.keys(letter).sort()).toEqual([
        "entryDate",
        "id",
        "title",
        "unlockAt",
      ]);
    }
    expect(exported.content).not.toContain(sentinel);
    expect(exported.content).toContain("Visible title");
    expect(exported.content).toContain("Status: Published");
    expect(exported.content).not.toContain("Distinct sealed title");
    expect(exported.content).not.toContain("Distinct sealed draft title");

    const summary = await journalRepository.getYearSummary(user, 2026, now);
    assertNoSentinel(summary);
    expect(summary.totalEntries).toBe(2);
    expect(summary.totalWords).toBe(3);
    expect(summary.months.find((month) => month.month === "2026-03")?.words).toBe(3);
    expect(summary.onThisDay).toMatchObject({
      id: olderSealed.id,
      preview: "",
      wordCount: 0,
      isLocked: true,
    });

    const snapshot = await journalRepository.getTodaySnapshot(
      user,
      "2026-03-12",
      now,
    );
    assertNoSentinel(snapshot);
    expect(snapshot).toMatchObject({
      hasEntry: true,
      entryCount: 2,
      wordCount: 3,
      isLocked: true,
    });
    expect(snapshot.hasEntry).toBe(true);

    const insights = await journalRepository.getInsights(user, now);
    assertNoSentinel(insights);

    const weekStart = "2026-03-02";
    const firstImport = await journalRepository.importFromWeeklyReviewResult(
      weeklyUser,
      weekStart,
      `Weekly frozen ${sentinel}`,
    );
    expect(firstImport.alreadyImported).toBe(false);
    await db
      .update(journalEntries)
      .set({ unlockAt: new Date(unlockIso), updatedAt: now })
      .where(eq(journalEntries.id, firstImport.entry.id));
    const duplicateImport = await journalRepository.importFromWeeklyReviewResult(
      weeklyUser,
      weekStart,
      "Different snapshot that must not overwrite",
    );
    assertNoSentinel(duplicateImport);
    expect(duplicateImport.alreadyImported).toBe(true);
    expect(duplicateImport.entry).toMatchObject({
      id: firstImport.entry.id,
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
      isLocked: true,
    });
    const weeklySentinelArchive = await journalRepository.listArchive(
      weeklyUser,
      { q: sentinel },
      now,
    );
    assertNoSentinel(weeklySentinelArchive);
    expect(weeklySentinelArchive.items).toEqual([]);
    expect(visible.id).toBeTruthy();
  });
});

describe("server draft autosave invariants", () => {
  it("rejects a draft payload targeting a published entry and writes nothing", async () => {
    const user = "repo-draft-a";
    const published = await journalRepository.create(user, {
      entryDate: "2026-07-01",
      body: "Published writing",
    });
    expect(published.isDraft).toBe(false);

    await expect(
      journalRepository.update(user, published.id, {
        version: published.version,
        body: "Autosave should not land here",
        isDraft: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Neither published→draft nor a content write happened.
    const after = await journalRepository.get(user, published.id);
    expect(after.isDraft).toBe(false);
    expect(after.body).toBe("Published writing");
    expect(after.version).toBe(published.version);

    // Explicit publish/update (`isDraft: false`) is untouched.
    const updated = await journalRepository.update(user, published.id, {
      version: published.version,
      body: "Explicit edit",
      isDraft: false,
    });
    expect(updated.isDraft).toBe(false);
    expect(updated.body).toBe("Explicit edit");
    expect(updated.version).toBe(2);
  });

  it("rejects a stale draft autosave from another device using baseUpdatedAt", async () => {
    const user = "repo-draft-occ";
    const draft = await journalRepository.create(user, {
      entryDate: "2026-07-03",
      body: "Device A initial text",
      isDraft: true,
    });
    // Device B saves first from the base it loaded.
    const deviceB = await journalRepository.update(user, draft.id, {
      version: draft.version,
      body: "Device B text",
      isDraft: true,
      baseUpdatedAt: draft.updatedAt,
    });
    expect(deviceB.body).toBe("Device B text");
    expect(deviceB.updatedAt).not.toBe(draft.updatedAt);

    // Device A still holds the original updatedAt: stale write must conflict
    // and leave Device B's text untouched.
    const conflict = await journalRepository
      .update(user, draft.id, {
        version: draft.version,
        body: "Device A follow-up",
        isDraft: true,
        baseUpdatedAt: draft.updatedAt,
      })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(VersionConflictError);
    expect((conflict as VersionConflictError).serverEntry).toMatchObject({
      id: draft.id,
      body: "Device B text",
      isDraft: true,
    });
    const after = await journalRepository.get(user, draft.id);
    expect(after.body).toBe("Device B text");
    expect(after.updatedAt).toBe(deviceB.updatedAt);

    // A client that has the latest updatedAt can still save.
    const retried = await journalRepository.update(user, draft.id, {
      version: draft.version,
      body: "Device A follow-up",
      isDraft: true,
      baseUpdatedAt: deviceB.updatedAt,
    });
    expect(retried.body).toBe("Device A follow-up");
  });

  it("draft→draft autosave creates no version snapshot and does not bump the version", async () => {
    const user = "repo-draft-b";
    const draft = await journalRepository.create(user, {
      entryDate: "2026-07-02",
      body: "Draft v1",
      isDraft: true,
    });
    expect(draft.isDraft).toBe(true);
    expect(draft.version).toBe(1);
    // Creating a draft writes no history snapshot at all.
    expect((await journalRepository.getWithDetails(user, draft.id)).versions).toHaveLength(0);

    const autosaved = await journalRepository.update(user, draft.id, {
      version: 1,
      body: "Draft v2 (autosaved)",
      isDraft: true,
    });
    expect(autosaved.isDraft).toBe(true);
    expect(autosaved.version).toBe(1);
    expect(
      (await journalRepository.getWithDetails(user, draft.id)).versions,
    ).toHaveLength(0);

    // A second autosave is still snapshot-free and version-stable.
    await journalRepository.update(user, draft.id, {
      version: 1,
      body: "Draft v3 (autosaved)",
      isDraft: true,
    });
    expect(
      (await journalRepository.getWithDetails(user, draft.id)).versions,
    ).toHaveLength(0);

    // Publishing still bumps the version and writes the first snapshot.
    const published = await journalRepository.update(user, draft.id, {
      version: 1,
      body: "Draft published",
      isDraft: false,
    });
    expect(published.version).toBe(2);
    expect(
      (await journalRepository.getWithDetails(user, draft.id)).versions.length,
    ).toBeGreaterThan(0);
  });

  it("keeps drafts out of year summary, streaks, heatmap, today snapshot, and insights", async () => {
    const user = "repo-draft-c";
    const now = new Date("2026-07-10T12:00:00.000Z");
    // Disable streak freezes so a gap day cannot be bridged by an auto-freeze:
    // that makes the draft-exclusion proof about the draft alone.
    await journalRepository.updateSettings(user, { freezesPerMonth: 0 });
    const day8 = await journalRepository.create(user, {
      entryDate: "2026-07-08",
      body: "Published day eight",
      feelings: ["calm"],
      energy: 4,
    });
    await journalRepository.create(user, {
      entryDate: "2026-07-10",
      body: "Published day ten",
      feelings: ["calm"],
      energy: 4,
    });
    // A draft on the gap date would bridge 07-08 → 07-10 into a 3-day streak
    // and add a heatmap day if drafts were counted anywhere.
    await journalRepository.create(user, {
      entryDate: "2026-07-09",
      body: "Draft should never be counted",
      feelings: ["anxious"],
      energy: 1,
      isDraft: true,
    });

    const summary = await journalRepository.getYearSummary(user, 2026, now);
    expect(summary.totalEntries).toBe(2);
    expect(summary.activeDays).toBe(2);
    expect(summary.totalWords).toBe(6);
    // Streak proof: without the draft the two published days are not adjacent.
    expect(summary.longestStreak).toBe(1);
    const draftDay = summary.days.find((day) => day.date === "2026-07-09");
    expect(draftDay?.entryCount ?? 0).toBe(0);
    expect(draftDay?.wordCount ?? 0).toBe(0);
    expect(draftDay?.level ?? 0).toBe(0);
    const july = summary.months.find((month) => month.month === "2026-07")!;
    expect(july).toMatchObject({ entries: 2, activeDays: 2, words: 6 });
    expect(JSON.stringify(summary)).not.toContain("Draft should never be counted");

    // Draft-only date contributes nothing to the today snapshot.
    const snapshot = await journalRepository.getTodaySnapshot(user, "2026-07-09", now);
    expect(snapshot.hasEntry).toBe(false);
    expect(snapshot.entryCount).toBe(0);
    expect(snapshot.wordCount).toBe(0);

    // Insights are computed from published entries only (no throw, no leak).
    const insights = await journalRepository.getInsights(user, now);
    expect(JSON.stringify(insights)).not.toContain("Draft should never be counted");
    expect(day8.isDraft).toBe(false);
  });

  it("publishing a draft makes it count toward summary, streaks, heatmap, and today snapshot", async () => {
    const user = "repo-draft-publish";
    const now = new Date("2026-08-05T12:00:00.000Z");
    await journalRepository.updateSettings(user, { freezesPerMonth: 0 });
    const draft = await journalRepository.create(user, {
      entryDate: "2026-08-05",
      body: "Draft today published later",
      feelings: ["hopeful"],
      energy: 4,
      isDraft: true,
    });

    const before = await journalRepository.getYearSummary(user, 2026, now);
    expect(before.totalEntries).toBe(0);
    expect(before.activeDays).toBe(0);
    expect(before.currentStreak).toBe(0);
    expect(before.longestStreak).toBe(0);
    const beforeSnapshot = await journalRepository.getTodaySnapshot(user, "2026-08-05", now);
    expect(beforeSnapshot.hasEntry).toBe(false);

    const published = await journalRepository.update(user, draft.id, {
      version: draft.version,
      body: "Draft today published later",
      isDraft: false,
    });
    expect(published.isDraft).toBe(false);

    const after = await journalRepository.getYearSummary(user, 2026, now);
    expect(after.totalEntries).toBe(1);
    expect(after.activeDays).toBe(1);
    expect(after.currentStreak).toBe(1);
    expect(after.longestStreak).toBe(1);
    expect(after.totalWords).toBe(4);
    expect(after.days.find((day) => day.date === "2026-08-05")?.entryCount).toBe(1);
    const afterSnapshot = await journalRepository.getTodaySnapshot(user, "2026-08-05", now);
    expect(afterSnapshot.hasEntry).toBe(true);
    expect(afterSnapshot.entryCount).toBe(1);
    expect(afterSnapshot.wordCount).toBe(4);
  });
});


describe("future letters: sealed metadata, reschedule, and sealed guards", () => {
  it("lists only metadata for sealed letters and due letters without bodies", async () => {
    const user = "repo-sealed-list-a";
    const now = new Date("2026-12-29T12:00:00.000Z");
    const sealed = await journalRepository.create(user, {
      entryDate: "2026-12-20",
      title: "Future letter",
      body: "SEALED_META_SENTINEL",
      tags: ["future"],
      unlockAt: "2027-01-15T00:00:00.000Z",
    });
    const sealedDraft = await journalRepository.create(user, {
      entryDate: "2026-12-21",
      title: "Future draft",
      body: "SEALED_DRAFT_SENTINEL",
      isDraft: true,
      unlockAt: "2027-02-01T00:00:00.000Z",
    });
    await journalRepository.create(user, {
      entryDate: "2026-12-22",
      title: "Already open",
      body: "Open body",
      unlockAt: "2026-12-01T00:00:00.000Z",
    });
    await journalRepository.create(user, {
      entryDate: "2026-12-23",
      title: "Plain entry",
      body: "Plain body",
    });
    await journalRepository.create("repo-sealed-list-b", {
      entryDate: "2026-12-20",
      title: "Other user future",
      body: "OTHER_USER_SEALED_SENTINEL",
      unlockAt: "2027-01-15T00:00:00.000Z",
    });

    const sealedList = await journalRepository.listSealedLetters(user, now);
    expect(sealedList.map((letter) => letter.id)).toEqual([sealed.id, sealedDraft.id]);
    expect(Object.keys(sealedList[0]!).sort()).toEqual([
      "entryDate",
      "id",
      "isDraft",
      "title",
      "unlockAt",
    ]);
    expect(sealedList[0]).toMatchObject({
      id: sealed.id,
      title: "Future letter",
      entryDate: "2026-12-20",
      unlockAt: "2027-01-15T00:00:00.000Z",
      isDraft: false,
    });
    expect(sealedList[1]).toMatchObject({
      id: sealedDraft.id,
      isDraft: true,
    });
    const sealedJson = JSON.stringify(sealedList);
    expect(sealedJson).not.toContain("SEALED_META_SENTINEL");
    expect(sealedJson).not.toContain("SEALED_DRAFT_SENTINEL");
    expect(sealedJson).not.toContain("OTHER_USER_SEALED_SENTINEL");
    expect(sealedJson).not.toContain("body");

    const dueLetter = await journalRepository.create(user, {
      entryDate: "2026-11-01",
      title: "Due letter",
      body: "DUE_SENTINEL",
      unlockAt: "2027-04-01T00:00:00.000Z",
    });
    const editedAfterOpen = await journalRepository.create(user, {
      entryDate: "2026-11-02",
      title: "Edited after opening",
      body: "EDITED_AFTER_OPEN_SENTINEL",
      unlockAt: "2027-04-02T00:00:00.000Z",
    });
    const db = testState.connection!.db;
    await db
      .update(journalEntries)
      .set({
        unlockAt: new Date("2026-12-29T08:00:00.000Z"),
        updatedAt: new Date("2026-12-01T00:00:00.000Z"),
      })
      .where(eq(journalEntries.id, dueLetter.id));
    await db
      .update(journalEntries)
      .set({
        unlockAt: new Date("2026-12-29T08:00:00.000Z"),
        updatedAt: new Date("2026-12-29T09:00:00.000Z"),
      })
      .where(eq(journalEntries.id, editedAfterOpen.id));

    const dueList = await journalRepository.listDueLetters(user, now);
    expect(dueList.map((letter) => letter.id)).toEqual([dueLetter.id]);
    expect(Object.keys(dueList[0]!).sort()).toEqual([
      "entryDate",
      "id",
      "isDraft",
      "title",
      "unlockAt",
    ]);
    expect(dueList[0]).toMatchObject({
      id: dueLetter.id,
      title: "Due letter",
      entryDate: "2026-11-01",
      unlockAt: "2026-12-29T08:00:00.000Z",
    });
    const dueJson = JSON.stringify(dueList);
    expect(dueJson).not.toContain("DUE_SENTINEL");
    expect(dueJson).not.toContain("EDITED_AFTER_OPEN_SENTINEL");
    expect(dueJson).not.toContain("body");
  });

  it("reschedules only unlockAt and updatedAt for a sealed letter and rejects invalid/non-sealed rows", async () => {
    const user = "repo-reschedule-a";
    const otherUser = "repo-reschedule-b";
    const now = new Date("2026-12-29T12:00:00.000Z");
    const letter = await journalRepository.create(user, {
      entryDate: "2026-12-20",
      title: "Keep title",
      body: "RESCHEDULE_BODY_SENTINEL",
      tags: ["keep"],
      feelings: ["calm"],
      unlockAt: "2027-01-15T00:00:00.000Z",
    });
    const other = await journalRepository.create(user, {
      entryDate: "2026-12-21",
      title: "Other letter",
      body: "OTHER_BODY",
      unlockAt: "2027-02-01T00:00:00.000Z",
    });
    const legacy = await journalRepository.create(user, {
      entryDate: "2026-01-01",
      title: "Legacy open time",
      body: "LEGACY_BODY",
      unlockAt: "2027-03-01T23:59:00.000Z",
    });
    const open = await journalRepository.create(user, {
      entryDate: "2026-12-22",
      body: "Open body",
      unlockAt: "2020-01-01T00:00:00.000Z",
    });
    const plain = await journalRepository.create(user, {
      entryDate: "2026-12-23",
      body: "Plain body",
    });

    const db = testState.connection!.db;
    const beforeRow = (id: string) =>
      db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.id, id))
        .then((rows) => rows[0]!);
    const beforeVersions = (id: string) =>
      db
        .select()
        .from(journalEntryVersions)
        .where(eq(journalEntryVersions.entryId, id));

    const beforeLetter = await beforeRow(letter.id);
    const beforeOther = await beforeRow(other.id);
    const beforeLegacy = await beforeRow(legacy.id);
    const beforeLetterVersions = await beforeVersions(letter.id);

    const newUnlockAt = "2027-06-01T00:00:00.000Z";
    const rescheduled = await journalRepository.rescheduleSealedLetter(
      user,
      letter.id,
      newUnlockAt,
      now,
    );
    expect(rescheduled).toEqual({
      id: letter.id,
      title: "Keep title",
      entryDate: "2026-12-20",
      unlockAt: newUnlockAt,
      isDraft: false,
    });
    expect(Object.keys(rescheduled).sort()).toEqual([
      "entryDate",
      "id",
      "isDraft",
      "title",
      "unlockAt",
    ]);

    const afterLetter = await beforeRow(letter.id);
    expect(afterLetter.unlockAt?.toISOString()).toBe(newUnlockAt);
    expect(afterLetter.updatedAt.getTime()).toBe(now.getTime());
    expect(afterLetter.body).toBe(beforeLetter.body);
    expect(afterLetter.bodyPlain).toBe(beforeLetter.bodyPlain);
    expect(afterLetter.title).toBe(beforeLetter.title);
    expect(afterLetter.tags).toEqual(beforeLetter.tags);
    expect(afterLetter.feelings).toEqual(beforeLetter.feelings);
    expect(afterLetter.version).toBe(beforeLetter.version);
    expect(afterLetter.createdAt.getTime()).toBe(beforeLetter.createdAt.getTime());

    const afterOther = await beforeRow(other.id);
    expect(afterOther.unlockAt?.toISOString()).toBe(
      beforeOther.unlockAt?.toISOString(),
    );
    expect(afterOther.updatedAt.getTime()).toBe(beforeOther.updatedAt.getTime());
    expect(afterOther.body).toBe(beforeOther.body);

    const afterLegacy = await beforeRow(legacy.id);
    expect(afterLegacy.unlockAt?.toISOString()).toBe("2027-03-01T23:59:00.000Z");
    expect(afterLegacy.updatedAt.getTime()).toBe(beforeLegacy.updatedAt.getTime());

    const afterLetterVersions = await beforeVersions(letter.id);
    expect(
      afterLetterVersions.map((version) => ({
        id: version.id,
        version: version.version,
        title: version.title,
        body: version.body,
        savedAt: version.savedAt.getTime(),
      })),
    ).toEqual(
      beforeLetterVersions.map((version) => ({
        id: version.id,
        version: version.version,
        title: version.title,
        body: version.body,
        savedAt: version.savedAt.getTime(),
      })),
    );

    await expect(
      journalRepository.rescheduleSealedLetter(
        user,
        letter.id,
        "2026-12-29T11:59:59.000Z",
        now,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.rescheduleSealedLetter(user, letter.id, "not-a-date", now),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.rescheduleSealedLetter(
        user,
        letter.id,
        "2026-12-29T12:00:00.000Z",
        now,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.rescheduleSealedLetter(
        user,
        open.id,
        newUnlockAt,
        now,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.rescheduleSealedLetter(
        user,
        plain.id,
        newUnlockAt,
        now,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.rescheduleSealedLetter(
        otherUser,
        letter.id,
        newUnlockAt,
        now,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    const unchangedAfterRejects = await beforeRow(letter.id);
    expect(unchangedAfterRejects.unlockAt?.toISOString()).toBe(newUnlockAt);
    expect(unchangedAfterRejects.updatedAt.getTime()).toBe(now.getTime());
    expect(unchangedAfterRejects.body).toBe("RESCHEDULE_BODY_SENTINEL");
  });

  it("blocks edits/autosave while sealed, hides history bodies, and allows edits after opening", async () => {
    const user = "repo-sealed-guard-a";
    const now = new Date("2026-12-29T12:00:00.000Z");
    const sealed = await journalRepository.create(user, {
      entryDate: "2026-12-20",
      title: "Sealed guard title",
      body: "SEALED_GUARD_SENTINEL",
      tags: ["guard"],
      unlockAt: "2030-01-01T00:00:00.000Z",
    });
    const sealedDraft = await journalRepository.create(user, {
      entryDate: "2026-12-21",
      title: "Sealed draft title",
      body: "SEALED_DRAFT_GUARD_SENTINEL",
      isDraft: true,
      unlockAt: "2030-01-01T00:00:00.000Z",
    });

    const details = await journalRepository.getWithDetails(user, sealed.id);
    expect(details.entry).toMatchObject({
      isLocked: true,
      body: "",
      bodyPlain: "",
      preview: "",
    });
    expect(details.versions.length).toBeGreaterThan(0);
    expect(details.versions.every((version) => version.body === "")).toBe(true);
    expect(JSON.stringify(details)).not.toContain("SEALED_GUARD_SENTINEL");

    const db = testState.connection!.db;
    const rowBefore = (
      await db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.id, sealed.id))
    )[0]!;

    const version = sealed.version ?? 1;
    await expect(
      journalRepository.update(user, sealed.id, {
        version,
        body: "Overwrite attempt",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealed.id, {
        version,
        title: "Renamed attempt",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealed.id, {
        version,
        isDraft: false,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealed.id, {
        version,
        isDraft: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealed.id, {
        version,
        unlockAt: "2031-01-01T00:00:00.000Z",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const draftVersion = sealedDraft.version ?? 1;
    await expect(
      journalRepository.update(user, sealedDraft.id, {
        version: draftVersion,
        isDraft: true,
        body: "Autosave attempt",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      journalRepository.update(user, sealedDraft.id, {
        version: draftVersion,
        isDraft: false,
        body: "Publish attempt",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const rowAfter = (
      await db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.id, sealed.id))
    )[0]!;
    expect(rowAfter.body).toBe(rowBefore.body);
    expect(rowAfter.title).toBe(rowBefore.title);
    expect(rowAfter.tags).toEqual(rowBefore.tags);
    expect(rowAfter.version).toBe(rowBefore.version);
    expect(rowAfter.updatedAt.getTime()).toBe(rowBefore.updatedAt.getTime());

    // Reschedule still works on the sealed row.
    const rescheduled = await journalRepository.rescheduleSealedLetter(
      user,
      sealed.id,
      "2030-06-01T00:00:00.000Z",
      now,
    );
    expect(rescheduled.unlockAt).toBe("2030-06-01T00:00:00.000Z");
    expect((await journalRepository.getWithDetails(user, sealed.id)).entry.body).toBe(
      "",
    );

    // Once the open instant passes, body and version history are readable and
    // normal edits work again.
    await db
      .update(journalEntries)
      .set({ unlockAt: new Date("2020-01-01T00:00:00.000Z") })
      .where(eq(journalEntries.id, sealed.id));
    const openedDetails = await journalRepository.getWithDetails(user, sealed.id);
    expect(openedDetails.entry.isLocked).toBe(false);
    expect(openedDetails.entry.body).toBe("SEALED_GUARD_SENTINEL");
    expect(
      openedDetails.versions.some((entryVersion) =>
        entryVersion.body.includes("SEALED_GUARD_SENTINEL"),
      ),
    ).toBe(true);

    const edited = await journalRepository.update(user, sealed.id, {
      body: "Edited after opening",
    });
    expect(edited.body).toBe("Edited after opening");
    expect(edited.version).toBeGreaterThanOrEqual(version + 1);
  });
});

describe("weekly review import", () => {
  it("stores a frozen snapshot verbatim with source labels and leaves the weekly review unchanged", async () => {
    const user = "repo-weekly-import-a";
    const db = testState.connection!.db;
    const weekStart = "2026-03-02";
    const reviewUpdatedAt = new Date("2026-03-09T08:00:00.000Z");
    await db.insert(weeklyReviews).values({
      userId: user,
      weekStart,
      note: "Saved weekly note.",
      updatedAt: reviewUpdatedAt,
    });
    const [beforeReview] = await db
      .select()
      .from(weeklyReviews)
      .where(
        and(
          eq(weeklyReviews.userId, user),
          eq(weeklyReviews.weekStart, weekStart),
        ),
      );
    const snapshot =
      "Weekly review — week of 2026-03-02\n\nExact **frozen** body.\n  trailing spaces  ";

    const result = await journalRepository.importFromWeeklyReviewResult(
      user,
      weekStart,
      snapshot,
    );

    expect(result.alreadyImported).toBe(false);
    expect(result.entry).toMatchObject({
      entryDate: weekStart,
      title: `Weekly reflection (${weekStart})`,
      body: snapshot,
      tags: ["weekly-review"],
      source: "weekly_review",
      sourceWeekStart: weekStart,
    });

    const rows = await db
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, user),
          eq(journalEntries.source, "weekly_review"),
        ),
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.body).toBe(snapshot);

    const archive = await journalRepository.listArchive(user);
    expect(archive.items).toHaveLength(1);
    expect(archive.items[0]).toMatchObject({
      id: result.entry.id,
      source: "weekly_review",
      sourceWeekStart: weekStart,
    });

    const [afterReview] = await db
      .select()
      .from(weeklyReviews)
      .where(
        and(
          eq(weeklyReviews.userId, user),
          eq(weeklyReviews.weekStart, weekStart),
        ),
      );
    expect(afterReview!.note).toBe("Saved weekly note.");
    expect(afterReview!.updatedAt.getTime()).toBe(
      beforeReview!.updatedAt.getTime(),
    );
    expect(afterReview!.updatedAt.getTime()).toBe(reviewUpdatedAt.getTime());
  });

  it("returns an existing active import unchanged for duplicates even with a different snapshot", async () => {
    const user = "repo-weekly-import-b";
    const weekStart = "2026-03-09";
    const first = await journalRepository.importFromWeeklyReviewResult(
      user,
      weekStart,
      "First frozen snapshot",
    );
    expect(first.alreadyImported).toBe(false);

    const duplicate = await journalRepository.importFromWeeklyReviewResult(
      user,
      weekStart,
      "Different snapshot that must not overwrite",
    );

    expect(duplicate.alreadyImported).toBe(true);
    expect(duplicate.entry.id).toBe(first.entry.id);
    expect(duplicate.entry.body).toBe(first.entry.body);
    expect(duplicate.entry.title).toBe(first.entry.title);
    expect(duplicate.entry.updatedAt).toBe(first.entry.updatedAt);
    expect(await journalRepository.list(user)).toHaveLength(1);
  });

  it("keeps legacy note-only imports working when no snapshot is supplied", async () => {
    const user = "repo-weekly-import-c";
    const db = testState.connection!.db;
    const weekStart = "2026-03-16";
    await db.insert(weeklyReviews).values({
      userId: user,
      weekStart,
      note: "  Legacy weekly reflection.  ",
      updatedAt: new Date("2026-03-22T10:00:00.000Z"),
    });

    const result = await journalRepository.importFromWeeklyReviewResult(
      user,
      weekStart,
    );

    expect(result.alreadyImported).toBe(false);
    expect(result.entry).toMatchObject({
      entryDate: weekStart,
      title: `Weekly reflection (${weekStart})`,
      body: "Legacy weekly reflection.",
      tags: ["weekly-review"],
      source: "weekly_review",
      sourceWeekStart: weekStart,
    });
  });
});
