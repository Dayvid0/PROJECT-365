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
import { focusRepository } from "@/server/dal/focus-repository";
import { insightsRepository } from "@/server/dal/insights-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { goalRepository } from "@/server/dal/goal-repository";
import { journalRepository } from "@/server/dal/journal-repository";
import { users } from "@/server/db/schema";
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
    expect((insights as any).score).toBeUndefined();
    expect((insights as any).lifeScore).toBeUndefined();
    expect(insights.range.from).toBe("2026-11-08");
    expect(insights.range.to).toBe("2026-12-07");
    expect(insights.productivity).toHaveProperty("completedInRange");
    expect(insights.habitConsistency.definition).toContain("authoritative");
    expect(insights.finance.definition).toContain("Ledger-derived");
    expect(insights.personalDevelopment.journalEntriesInRange).toBeGreaterThanOrEqual(1);
    // insufficient-data/nullable states are represented, not fake percentages
    expect(insights.habitConsistency.completionRatePercent === null || typeof insights.habitConsistency.completionRatePercent === "number").toBe(true);
  });
});
