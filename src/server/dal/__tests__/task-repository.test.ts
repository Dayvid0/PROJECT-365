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

  return {
    db: connection.db,
    dbConnection: connection,
    libsqlClient: connection.client,
    createDbConnection,
  };
});

import { GET as recurrenceCronGet } from "@/app/api/cron/recurrence/route";
import { taskRepository } from "@/server/dal/task-repository";
import { users } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "@/server/dal/errors";

const userA = "task-user-a";
const userB = "task-user-b";

beforeAll(async () => {
  const db = testState.connection!.db;
  const now = new Date();
  await db.insert(users).values([
    { id: userA, name: "Task A", email: "task-a@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
    { id: userB, name: "Task B", email: "task-b@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
  ]);
});

describe("task repository", () => {
  it("creates, reads, updates, completes, reopens and archives tasks with events atomically", async () => {
    const created = await taskRepository.create(userA, {
      title: "Write report",
      notes: "Draft v1",
      priority: "high",
      energy: "medium",
      dueOn: "2026-12-10",
      scheduledOn: "2026-12-09",
      startMinute: 540,
      endMinute: 600,
      timezone: "UTC",
      tags: ["Work", "work", "focus"],
    }, new Date("2026-12-01T08:00:00.000Z"));

    expect(created.status).toBe("pending");
    expect(created.tags).toEqual(["work", "focus"]);
    expect(created.completedAt).toBeNull();

    const fetched = await taskRepository.get(userA, created.id);
    expect(fetched.title).toBe("Write report");

    const completed = await taskRepository.update(userA, created.id, { action: "complete" }, new Date("2026-12-02T08:00:00.000Z"));
    expect(completed.status).toBe("completed");
    expect(completed.completedAt).toBe("2026-12-02T08:00:00.000Z");

    const reopened = await taskRepository.update(userA, created.id, { action: "reopen" }, new Date("2026-12-03T08:00:00.000Z"));
    expect(reopened.status).toBe("pending");
    expect(reopened.completedAt).toBeNull();

    const archived = await taskRepository.archive(userA, created.id, new Date("2026-12-04T08:00:00.000Z"));
    expect(archived.archivedAt).toBe("2026-12-04T08:00:00.000Z");
    expect(archived.status).toBe("pending");

    const events = await taskRepository.getEvents(userA, created.id);
    const kinds = events.map((e) => e.kind);
    expect(kinds).toContain("created");
    expect(kinds).toContain("status_changed");
    expect(kinds).toContain("archived");

    // archived excluded by default list
    const listed = await taskRepository.list(userA, { limit: 100 });
    expect(listed.tasks.find((t) => t.id === created.id)).toBeUndefined();
    const listedAll = await taskRepository.list(userA, { limit: 100, includeArchived: "1" });
    expect(listedAll.tasks.find((t) => t.id === created.id)).toBeDefined();
  });

  it("enforces ownership isolation on reads and writes", async () => {
    const created = await taskRepository.create(userA, { title: "Private task" }, new Date("2026-12-01T00:00:00.000Z"));

    await expect(taskRepository.get(userB, created.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(taskRepository.update(userB, created.id, { title: "Hacked" }, new Date("2026-12-01T00:00:00.000Z"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(taskRepository.archive(userB, created.id, new Date("2026-12-01T00:00:00.000Z"))).rejects.toBeInstanceOf(NotFoundError);

    const still = await taskRepository.get(userA, created.id);
    expect(still.title).toBe("Private task");
    expect((await taskRepository.list(userB, { limit: 100 })).tasks.find((t) => t.id === created.id)).toBeUndefined();
  });

  it("rejects invalid parent references and depth violations", async () => {
    const parent = await taskRepository.create(userA, { title: "Parent" }, new Date("2026-12-01T00:00:00.000Z"));
    const child = await taskRepository.create(userA, { title: "Child", parentTaskId: parent.id }, new Date("2026-12-01T00:00:00.000Z"));

    await expect(
      taskRepository.create(userA, { title: "Grandchild", parentTaskId: child.id }, new Date("2026-12-01T00:00:00.000Z"))
    ).rejects.toBeInstanceOf(ValidationError);

    const otherParent = await taskRepository.create(userB, { title: "Other parent" }, new Date("2026-12-01T00:00:00.000Z"));
    await expect(
      taskRepository.create(userA, { title: "Cross-tenant child", parentTaskId: otherParent.id }, new Date("2026-12-01T00:00:00.000Z"))
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects weekly recurrence rules with empty weekdays (F1)", async () => {
    await expect(taskRepository.createRule(userA, {
      title: "Bad weekly",
      frequency: "weekly",
      interval: 1,
      weekdays: [],
      startsOn: "2026-12-07",
      timezone: "UTC",
    }, new Date("2026-12-07T00:00:00.000Z"))).rejects.toThrow(/weekday/i);
  });

  it("generates recurrence occurrences idempotently and is safe under repeated/concurrent-style calls", async () => {
    const { rule, created } = await taskRepository.createRule(userA, {
      title: "Daily standup",
      frequency: "daily",
      interval: 1,
      weekdays: [],
      startsOn: "2026-12-01",
      endsOn: "2026-12-05",
      timezone: "UTC",
      tags: ["team"],
    }, new Date("2026-11-30T00:00:00.000Z"));

    expect(created).toBe(5);
    const listed1 = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" })).tasks.filter((t) => t.recurrenceRuleId === rule.id);
    expect(listed1).toHaveLength(5);

    const again = await taskRepository.ensureOccurrences(userA, rule.id, "2026-12-05", new Date("2026-12-01T00:00:00.000Z"));
    expect(again.created).toBe(0);

    // Retry-safe/idempotent repeated calls (single-connection in-memory DB cannot run parallel transactions).
    for (let i = 0; i < 5; i++) {
      const r = await taskRepository.ensureOccurrences(userA, rule.id, "2026-12-05", new Date("2026-12-01T00:00:00.000Z"));
      expect(r.created).toBe(0);
    }
    const listed3 = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" })).tasks.filter((t) => t.recurrenceRuleId === rule.id);
    expect(listed3).toHaveLength(5);
    expect(new Set(listed3.map((t) => t.occurrenceOn)).size).toBe(5);
  });

  it("preserves completed/rescheduled occurrences and removes only untouched future ones on rule updates", async () => {
    const { rule } = await taskRepository.createRule(userA, {
      title: "Weekly plan",
      frequency: "weekly",
      interval: 1,
      weekdays: [1], // Monday
      startsOn: "2026-12-01", // 2026-12-07 is the first Monday on/after
      endsOn: "2026-12-29",
      timezone: "UTC",
    }, new Date("2026-11-20T00:00:00.000Z"));

    const occurrences = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" }))
      .tasks.filter((t) => t.recurrenceRuleId === rule.id)
      .sort((a, b) => (a.occurrenceOn ?? "").localeCompare(b.occurrenceOn ?? ""));
    expect(occurrences.map((t) => t.occurrenceOn)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);

    // Complete first occurrence
    await taskRepository.update(userA, occurrences[0]!.id, { action: "complete" }, new Date("2026-12-07T10:00:00.000Z"));
    // Reschedule second occurrence (user change) - keeps occurrenceOn
    await taskRepository.update(userA, occurrences[1]!.id, { scheduledOn: "2026-12-15" }, new Date("2026-12-08T10:00:00.000Z"));

    // Update rule to end earlier (drop 28th) and change title (future generation only)
    const result = await taskRepository.updateRule(userA, rule.id, {
      title: "Weekly planning",
      endsOn: "2026-12-22",
    }, new Date("2026-12-09T10:00:00.000Z"));

    expect(result.rule.title).toBe("Weekly planning");
    expect(result.deletedFutureOccurrences).toBeGreaterThanOrEqual(1); // 2026-12-28 removed

    const after = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" }))
      .tasks.filter((t) => t.recurrenceRuleId === rule.id)
      .sort((a, b) => (a.occurrenceOn ?? "").localeCompare(b.occurrenceOn ?? ""));

    const byDate = new Map(after.map((t) => [t.occurrenceOn, t]));
    expect(byDate.has("2026-12-07")).toBe(true);
    expect(byDate.get("2026-12-07")?.status).toBe("completed"); // preserved
    expect(byDate.has("2026-12-14")).toBe(true);
    expect(byDate.get("2026-12-14")?.scheduledOn).toBe("2026-12-15"); // reschedule preserved
    expect(byDate.get("2026-12-14")?.title).toBe("Weekly plan"); // existing occurrence not rewritten
    expect(byDate.has("2026-12-21")).toBe(true);
    expect(byDate.has("2026-12-28")).toBe(false); // removed untouched future occurrence
  });

  it("ends a series without deleting completed/past history and is idempotent", async () => {
    const { rule } = await taskRepository.createRule(userA, {
      title: "Daily check",
      frequency: "daily",
      interval: 1,
      weekdays: [],
      startsOn: "2026-12-01",
      endsOn: "2026-12-10",
      timezone: "UTC",
    }, new Date("2026-12-01T00:00:00.000Z"));

    const rows = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" }))
      .tasks.filter((t) => t.recurrenceRuleId === rule.id)
      .sort((a, b) => (a.occurrenceOn ?? "").localeCompare(b.occurrenceOn ?? ""));
    // complete one past-ish row
    await taskRepository.update(userA, rows[0]!.id, { action: "complete" }, new Date("2026-12-01T09:00:00.000Z"));

    const ended = await taskRepository.endRule(userA, rule.id, new Date("2026-12-03T00:00:00.000Z"));
    expect(ended.rule.isActive).toBe(false);
    expect(ended.rule.endsOn).toBe("2026-12-02");

    const after = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" }))
      .tasks.filter((t) => t.recurrenceRuleId === rule.id);
    // completed occurrence remains
    expect(after.some((t) => t.occurrenceOn === "2026-12-01" && t.status === "completed")).toBe(true);
    // future untouched occurrences removed (04..10 are after today 2026-12-03)
    expect(after.some((t) => t.occurrenceOn === "2026-12-10")).toBe(false);

    const endedAgain = await taskRepository.endRule(userA, rule.id, new Date("2026-12-03T00:00:00.000Z"));
    expect(endedAgain.rule.isActive).toBe(false);
  });
});

describe("recurrence cron route", () => {
  it("rejects bad secret when configured and succeeds when authorized", async () => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-secret";
    try {
      const unauthorized = await recurrenceCronGet(new Request("http://localhost/api/cron/recurrence", {
        headers: { authorization: "Bearer wrong" },
      }));
      expect(unauthorized.status).toBe(401);

      const ok = await recurrenceCronGet(new Request("http://localhost/api/cron/recurrence", {
        headers: { authorization: "Bearer test-secret" },
      }));
      expect(ok.status).toBe(200);
      const body = await ok.json() as { ok: boolean; rulesProcessed: number; tasksCreated: number };
      expect(body.ok).toBe(true);
      expect(typeof body.rulesProcessed).toBe("number");
      expect(typeof body.tasksCreated).toBe("number");
    } finally {
      if (prev === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prev;
    }
  });

  it("is retry-safe/idempotent (repeated runs do not duplicate occurrences)", async () => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-secret";
    try {
      // Create an active rule that will be picked up by the cron horizon.
      const { rule } = await taskRepository.createRule(userA, {
        title: "Cron rule",
        frequency: "daily",
        interval: 1,
        weekdays: [],
        startsOn: "2026-12-01",
        endsOn: "2026-12-03",
        timezone: "UTC",
      }, new Date("2026-12-01T00:00:00.000Z"));

      const before = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" })).tasks.filter((t) => t.recurrenceRuleId === rule.id);
      const countBefore = before.length;

      const first = await recurrenceCronGet(new Request("http://localhost/api/cron/recurrence", { headers: { authorization: "Bearer test-secret" } }));
      expect(first.status).toBe(200);
      const second = await recurrenceCronGet(new Request("http://localhost/api/cron/recurrence", { headers: { authorization: "Bearer test-secret" } }));
      expect(second.status).toBe(200);
      const secondBody = await second.json() as { ok: boolean; tasksCreated: number };
      expect(secondBody.ok).toBe(true);

      const after = (await taskRepository.list(userA, { limit: 200, includeArchived: "1" })).tasks.filter((t) => t.recurrenceRuleId === rule.id);
      expect(after.length).toBe(countBefore);
    } finally {
      if (prev === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prev;
    }
  });
});
