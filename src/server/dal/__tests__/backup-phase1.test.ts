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
import { taskRepository } from "@/server/dal/task-repository";
import { eventRepository } from "@/server/dal/event-repository";
import { users } from "@/server/db/schema";

const userId = "backup-user";

beforeAll(async () => {
  const db = testState.connection!.db;
  const now = new Date();
  await db.insert(users).values({ id: userId, name: "Backup User", email: "backup@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now });
});

describe("workspace backup/restore phase 1", () => {
  it("exports and restores v3 task/planner data with remapped IDs", async () => {
    const rule = await taskRepository.createRule(userId, { title: "Daily", frequency: "daily", interval: 1, weekdays: [], startsOn: "2026-12-01", endsOn: "2026-12-03", timezone: "UTC" }, new Date("2026-12-01T00:00:00.000Z"));
    const task = await taskRepository.create(userId, { title: "Standalone", scheduledOn: "2026-12-02", timezone: "UTC" }, new Date("2026-12-01T00:00:00.000Z"));
    await taskRepository.update(userId, task.id, { action: "complete" }, new Date("2026-12-02T00:00:00.000Z"));
    await eventRepository.create(userId, { title: "Meeting", startDate: "2026-12-02", endDate: "2026-12-02", isAllDay: true, timezone: "UTC" }, new Date("2026-12-01T00:00:00.000Z"));

    const backup = await workspaceRepository.getWorkspaceBackup(userId);
    expect(backup.version).toBe(3);
    expect((backup.tasks ?? []).length).toBeGreaterThan(0);
    expect((backup.taskRecurrenceRules ?? []).length).toBeGreaterThan(0);
    expect((backup.calendarEvents ?? []).length).toBeGreaterThan(0);

    // wipe by restoring an empty v3 backup then restore original
    const empty = { ...backup, taskRecurrenceRules: [], tasks: [], taskEvents: [], calendarEvents: [] };
    await workspaceRepository.restoreWorkspace(userId, workspaceBackupSchema.parse(empty));
    expect((await taskRepository.list(userId, { limit: 100, includeArchived: "1", status: "all" })).tasks).toHaveLength(0);

    await workspaceRepository.restoreWorkspace(userId, workspaceBackupSchema.parse(backup));
    const restoredTasks = (await taskRepository.list(userId, { limit: 200, includeArchived: "1", status: "all" })).tasks;
    expect(restoredTasks.length).toBe((backup.tasks ?? []).length);
    // IDs are remapped
    expect(restoredTasks.some((t) => t.id === task.id)).toBe(false);
    expect(restoredTasks.some((t) => t.title === "Standalone" && t.status === "completed")).toBe(true);
    const restoredRuleIds = new Set(restoredTasks.map((t) => t.recurrenceRuleId).filter(Boolean));
    expect(restoredRuleIds.size).toBe(1);
    expect(restoredRuleIds.has(rule.rule.id)).toBe(false);
  });

  it("does not wipe existing tasks when restoring an older backup without task sections", async () => {
    // ensure there is task data
    await taskRepository.create(userId, { title: "Keep me", timezone: "UTC" }, new Date("2026-12-03T00:00:00.000Z"));
    const before = (await taskRepository.list(userId, { limit: 200, includeArchived: "1", status: "all" })).tasks;
    expect(before.some((t) => t.title === "Keep me")).toBe(true);

    const backup = await workspaceRepository.getWorkspaceBackup(userId);
    const legacy = JSON.parse(JSON.stringify(backup));
    legacy.version = 2;
    delete legacy.taskRecurrenceRules;
    delete legacy.tasks;
    delete legacy.taskEvents;
    delete legacy.calendarEvents;

    await workspaceRepository.restoreWorkspace(userId, workspaceBackupSchema.parse(legacy));
    const after = (await taskRepository.list(userId, { limit: 200, includeArchived: "1", status: "all" })).tasks;
    expect(after.some((t) => t.title === "Keep me")).toBe(true);
  });

  it("rejects malformed task backup references without partial restore", async () => {
    const backup = await workspaceRepository.getWorkspaceBackup(userId);
    const bad = JSON.parse(JSON.stringify(backup));
    bad.tasks = [{
      id: "t1", parentTaskId: null, title: "Bad", notes: null, status: "pending", priority: "medium", energy: "medium",
      dueOn: null, scheduledOn: null, startMinute: null, endMinute: null, timezone: "UTC", recurrenceRuleId: "missing-rule",
      occurrenceOn: null, tags: [], position: 0, completedAt: null, cancelledAt: null, archivedAt: null,
      createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    }];
    bad.taskEvents = [];

    const before = (await taskRepository.list(userId, { limit: 200, includeArchived: "1", status: "all" })).tasks;
    await expect(workspaceRepository.restoreWorkspace(userId, workspaceBackupSchema.parse(bad))).rejects.toThrow();
    const after = (await taskRepository.list(userId, { limit: 200, includeArchived: "1", status: "all" })).tasks;
    expect(after.length).toBe(before.length);
  });
});
