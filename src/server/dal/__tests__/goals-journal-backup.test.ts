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
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { goalRepository } from "@/server/dal/goal-repository";
import { journalRepository } from "@/server/dal/journal-repository";
import { habits, users } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "@/server/dal/errors";

const userA = "goal-user-a";
const userB = "goal-user-b";

beforeAll(async () => {
  const db = testState.connection!.db;
  const now = new Date();
  await db.insert(users).values([
    { id: userA, name: "A", email: "a@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
    { id: userB, name: "B", email: "b@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
  ]);
});

describe("goals ownership and behavior", () => {
  it("rejects cross-user goal access and milestone/link mutation", async () => {
    const goal = await goalRepository.create(userA, { title: "Private goal" });
    await expect(goalRepository.get(userB, goal.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(goalRepository.update(userB, goal.id, { title: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(goalRepository.delete(userB, goal.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(goalRepository.addMilestone(userB, goal.id, { title: "ms" })).rejects.toBeInstanceOf(NotFoundError);

    const ms = await goalRepository.addMilestone(userA, goal.id, { title: "Mine" });
    await expect(goalRepository.updateMilestone(userB, goal.id, ms.id, { completed: true })).rejects.toBeInstanceOf(NotFoundError);
    await expect(goalRepository.deleteMilestone(userB, goal.id, ms.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects linking another user's entity and does not delete entity when link removed", async () => {
    const goal = await goalRepository.create(userA, { title: "Link goal" });
    const db = testState.connection!.db;
    const now = new Date();
    const [habitA] = await db.insert(habits).values({ userId: userA, name: "A habit", category: "health", kind: "check_in", color: "#22c55e", position: 0, isActive: true, createdAt: now, updatedAt: now } as any).returning();
    const [habitB] = await db.insert(habits).values({ userId: userB, name: "B habit", category: "health", kind: "check_in", color: "#22c55e", position: 0, isActive: true, createdAt: now, updatedAt: now } as any).returning();

    await expect(goalRepository.addLink(userA, goal.id, { entityType: "habit", entityId: habitB!.id, label: "nope" })).rejects.toBeInstanceOf(ValidationError);

    const link = await goalRepository.addLink(userA, goal.id, { entityType: "habit", entityId: habitA!.id, label: "ok" });
    await goalRepository.deleteLink(userA, goal.id, link.id);
    const list = await workspaceRepository.listHabits(userA);
    expect(list.some((h: any) => h.id === habitA!.id)).toBe(true); // underlying entity preserved
  });

  it("logs progress history and keeps currentValue consistent (no milestone/link double-count)", async () => {
    const goal = await goalRepository.create(userA, { title: "Progress", targetValue: 10, currentValue: 0, unit: "pages" });
    await goalRepository.addMilestone(userA, goal.id, { title: "m1" });
    await goalRepository.addProgress(userA, goal.id, { value: 3, note: "day 1", recordedOn: "2026-12-01" });
    await goalRepository.addProgress(userA, goal.id, { value: 5, note: "day 2", recordedOn: "2026-12-02" });
    const loaded = await goalRepository.get(userA, goal.id);
    expect(loaded.currentValue).toBe(5); // last logged value, not summed with milestones
    expect(loaded.progressHistory).toHaveLength(2);
    expect(loaded.milestones).toHaveLength(1);
  });
});

describe("journal and goals backup/restore", () => {
  it("round-trips journal and goals with remapped IDs and preserved relationships", async () => {
    const journal = await journalRepository.create(userA, { entryDate: "2026-12-01", title: "J", body: "hello-roundtrip", tags: ["t"] });
    const goal = await goalRepository.create(userA, { title: "Backup goal", targetValue: 5, currentValue: 1, startDate: "2026-12-01", targetDate: "2026-12-31" });
    const ms = await goalRepository.addMilestone(userA, goal.id, { title: "MS" });
    await goalRepository.addProgress(userA, goal.id, { value: 2, note: "p", recordedOn: "2026-12-02" });
    await goalRepository.addLink(userA, goal.id, { entityType: "journal", entityId: journal.id, label: "journal link" });

    const backup = await workspaceRepository.getWorkspaceBackup(userA);
    expect((backup.journalEntries ?? []).some((e) => e.id === journal.id)).toBe(true);
    expect((backup.goals ?? []).some((g) => g.id === goal.id)).toBe(true);
    const journalCount = (backup.journalEntries ?? []).length;
    const goalCount = (backup.goals ?? []).length;

    // wipe via empty sections then restore
    const empty = { ...backup, journalEntries: [], goals: [], goalMilestones: [], goalLinks: [], goalProgressEntries: [] };
    await workspaceRepository.restoreWorkspace(userA, workspaceBackupSchema.parse(empty));
    expect((await journalRepository.list(userA))).toHaveLength(0);
    expect((await goalRepository.list(userA))).toHaveLength(0);

    await workspaceRepository.restoreWorkspace(userA, workspaceBackupSchema.parse(backup));
    const journals = await journalRepository.list(userA);
    expect(journals).toHaveLength(journalCount);
    const restoredJournal = journals.find((e) => e.body === "hello-roundtrip")!;
    expect(restoredJournal).toBeTruthy();
    expect(restoredJournal.id).not.toBe(journal.id);

    const goals = await goalRepository.list(userA);
    expect(goals).toHaveLength(goalCount);
    const restored = goals.find((g) => g.title === "Backup goal")!;
    expect(restored).toBeTruthy();
    expect(restored.id).not.toBe(goal.id);
    expect(restored.milestones).toHaveLength(1);
    expect(restored.milestones[0]!.id).not.toBe(ms.id);
    expect(restored.progressHistory).toHaveLength(1);
    expect(restored.links).toHaveLength(1);
    expect(restored.links[0]!.entityType).toBe("journal");
    expect(restored.links[0]!.entityId).toBe(restoredJournal.id); // remapped
  });

  it("does not wipe existing journal/goals when restoring legacy backup without those sections", async () => {
    await journalRepository.create(userA, { entryDate: "2026-12-03", title: "Keep", body: "keep me" });
    await goalRepository.create(userA, { title: "Keep goal" });
    const beforeJ = await journalRepository.list(userA);
    const beforeG = await goalRepository.list(userA);

    const backup = await workspaceRepository.getWorkspaceBackup(userA);
    const legacy = JSON.parse(JSON.stringify(backup));
    legacy.version = 2;
    delete legacy.journalEntries;
    delete legacy.goals;
    delete legacy.goalMilestones;
    delete legacy.goalLinks;
    delete legacy.goalProgressEntries;
    await workspaceRepository.restoreWorkspace(userA, workspaceBackupSchema.parse(legacy));

    const afterJ = await journalRepository.list(userA);
    const afterG = await goalRepository.list(userA);
    expect(afterJ.length).toBe(beforeJ.length);
    expect(afterG.length).toBe(beforeG.length);
    expect(afterJ.some((e) => e.body === "keep me")).toBe(true);
    expect(afterG.some((g) => g.title === "Keep goal" || g.title === "Backup goal")).toBe(true);
  });

  it("rejects malformed backup references and does not partially wipe data", async () => {
    const backup = await workspaceRepository.getWorkspaceBackup(userA);
    const beforeJ = await journalRepository.list(userA);
    const beforeG = await goalRepository.list(userA);

    const malformed = JSON.parse(JSON.stringify(backup));
    malformed.goals = [{ ...(malformed.goals?.[0] ?? { id: "g1", title: "x", description: null, targetValue: null, currentValue: 0, unit: null, status: "active", startDate: null, targetDate: null, completedAt: null, reviewNote: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }) }];
    malformed.goalMilestones = [{ id: "m1", goalId: "missing-goal", title: "bad", dueDate: null, completedAt: null, position: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }];
    malformed.goalLinks = [];
    malformed.goalProgressEntries = [];

    await expect(workspaceRepository.restoreWorkspace(userA, workspaceBackupSchema.parse(malformed))).rejects.toBeInstanceOf(ValidationError);

    const afterJ = await journalRepository.list(userA);
    const afterG = await goalRepository.list(userA);
    expect(afterJ.length).toBe(beforeJ.length);
    expect(afterG.length).toBe(beforeG.length);
  });
});
