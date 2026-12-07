import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "daymark-tasks-route-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir, userId: "tasks-route-user", otherUserId: "tasks-route-other" };
});

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/auth", () => ({
  auth: {
    api: { getSession: async () => ({ user: { id: fixture.userId }, session: { userId: fixture.userId } }) },
  },
}));

import { GET as listTasks, POST as createTask } from "@/app/api/workspace/tasks/route";
import { DELETE as archiveTask, GET as getTask, PATCH as patchTask } from "@/app/api/workspace/tasks/[taskId]/route";
import { GET as listRules, POST as createRule } from "@/app/api/workspace/task-recurrence-rules/route";
import { DELETE as endRule, GET as getRule, PATCH as patchRule } from "@/app/api/workspace/task-recurrence-rules/[ruleId]/route";
import { db, libsqlClient, users } from "@/server/db";

const origin = "http://localhost";
const req = (path: string, method: string, body?: unknown) =>
  new Request(`${origin}${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const now = new Date();
  await db.insert(users).values([
    { id: fixture.userId, name: "Tasks User", email: "tasks-route@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
    { id: fixture.otherUserId, name: "Other User", email: "tasks-route-other@example.test", emailVerified: false, image: null, timezone: "UTC", createdAt: now, updatedAt: now },
  ]);
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("task routes", () => {
  it("creates, lists, reads, updates, completes, archives tasks through HTTP", async () => {
    const createRes = await createTask(req("/api/workspace/tasks", "POST", {
      title: "Ship WP3",
      notes: "route test",
      priority: "high",
      energy: "medium",
      dueOn: "2026-12-10",
      scheduledOn: "2026-12-09",
      startMinute: 540,
      endMinute: 600,
      timezone: "UTC",
      tags: ["Work"],
    }));
    expect(createRes.status).toBe(201);
    const { task } = await createRes.json() as { task: { id: string; status: string; title: string; tags: string[] } };
    expect(task.status).toBe("pending");
    expect(task.tags).toEqual(["work"]);

    const listRes = await listTasks(req("/api/workspace/tasks?status=pending&limit=10", "GET"));
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as { tasks: Array<{ id: string }>; nextCursor: string | null };
    expect(listBody.tasks.some((t) => t.id === task.id)).toBe(true);

    const getRes = await getTask(req(`/api/workspace/tasks/${task.id}`, "GET"), { params: Promise.resolve({ taskId: task.id }) });
    expect(getRes.status).toBe(200);

    const patchRes = await patchTask(req(`/api/workspace/tasks/${task.id}`, "PATCH", { action: "complete" }), { params: Promise.resolve({ taskId: task.id }) });
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json() as { task: { status: string; completedAt: string | null } };
    expect(patched.task.status).toBe("completed");
    expect(patched.task.completedAt).toBeTruthy();

    const archiveRes = await archiveTask(req(`/api/workspace/tasks/${task.id}`, "DELETE"), { params: Promise.resolve({ taskId: task.id }) });
    expect(archiveRes.status).toBe(200);
    const archived = await archiveRes.json() as { task: { archivedAt: string | null } };
    expect(archived.task.archivedAt).toBeTruthy();
  });

  it("rejects invalid payloads", async () => {
    const badCreate = await createTask(req("/api/workspace/tasks", "POST", { title: "" }));
    expect(badCreate.status).toBe(400);

    const badJson = await createTask(new Request(`${origin}/api/workspace/tasks`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" }));
    expect(badJson.status).toBe(400);

    const createRes = await createTask(req("/api/workspace/tasks", "POST", { title: "Valid" }));
    const { task } = await createRes.json() as { task: { id: string } };

    const badPatch = await patchTask(req(`/api/workspace/tasks/${task.id}`, "PATCH", { status: "completed" }), { params: Promise.resolve({ taskId: task.id }) });
    expect(badPatch.status).toBe(400); // unknown field (strict)

    const badTime = await patchTask(req(`/api/workspace/tasks/${task.id}`, "PATCH", { startMinute: 600, endMinute: 600 }), { params: Promise.resolve({ taskId: task.id }) });
    expect(badTime.status).toBe(400);
  });

  it("creates/updates/ends recurrence rules through HTTP", async () => {
    const createRes = await createRule(req("/api/workspace/task-recurrence-rules", "POST", {
      title: "Weekly review",
      frequency: "weekly",
      interval: 1,
      weekdays: [1],
      startsOn: "2026-12-07",
      endsOn: "2026-12-28",
      timezone: "UTC",
    }));
    expect(createRes.status).toBe(201);
    const created = await createRes.json() as { rule: { id: string; isActive: boolean }; created: number };
    expect(created.rule.isActive).toBe(true);
    expect(created.created).toBeGreaterThan(0);

    const listRes = await listRules();
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as { rules: Array<{ id: string }> };
    expect(listBody.rules.some((r) => r.id === created.rule.id)).toBe(true);

    const getRes = await getRule(req(`/api/workspace/task-recurrence-rules/${created.rule.id}`, "GET"), { params: Promise.resolve({ ruleId: created.rule.id }) });
    expect(getRes.status).toBe(200);

    const patchRes = await patchRule(req(`/api/workspace/task-recurrence-rules/${created.rule.id}`, "PATCH", { title: "Weekly planning" }), { params: Promise.resolve({ ruleId: created.rule.id }) });
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json() as { rule: { title: string } };
    expect(patched.rule.title).toBe("Weekly planning");

    const endRes = await endRule(req(`/api/workspace/task-recurrence-rules/${created.rule.id}`, "DELETE"), { params: Promise.resolve({ ruleId: created.rule.id }) });
    expect(endRes.status).toBe(200);
    const ended = await endRes.json() as { rule: { isActive: boolean } };
    expect(ended.rule.isActive).toBe(false);
  });
});
