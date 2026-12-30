import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-check-ins-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir, userId: "grid-test-user" };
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
    api: { getSession: async () => ({ user: { id: fixture.userId }, session: { userId: fixture.userId } }) },
  },
}));

import { DELETE as unexcuse, POST as excuse } from "@/app/api/workspace/exceptions/route";
import { GET as readLogs, PUT as saveLogs } from "@/app/api/workspace/logs/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import type { HabitLog } from "@/domain/types";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, users } from "@/server/db";

const origin = "http://localhost";
const date = "2026-12-03";
const month = date.slice(0, 7);
const updatedAt = "2026-12-03T12:02:00.000Z";
const request = (path: string, method: string, body?: unknown) => new Request(`${origin}/api/workspace/${path}`, {
  method,
  headers: { "content-type": "application/json", [WORKSPACE_SCOPE_HEADER]: fixture.userId },
  body: body === undefined ? undefined : JSON.stringify(body),
});

async function createHabit(name: string) {
  return workspaceRepository.createHabit(fixture.userId, {
    name, category: "health", color: "#237140", order: 0, isActive: true,
    kind: "timer", targetDurationSeconds: 120,
  });
}

async function save(habitId: string, ...edits: Partial<HabitLog>[]) {
  const response = await saveLogs(request("logs", "PUT", edits.map((edit) => ({ habitId, date, updatedAt, ...edit }))));
  expect(response.status).toBe(200);
}

async function read(habitId: string) {
  const response = await readLogs(request(`logs?month=${month}`, "GET"));
  expect(response.status).toBe(200);
  const { logs } = await response.json() as { logs: HabitLog[] };
  return logs.filter((log) => log.habitId === habitId);
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(users).values({ id: fixture.userId, name: "Grid test", email: "grid@example.test" });
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("Grid check-in writes", () => {
  it("changes only the submitted fields on the selected occurrence, including for old check-ins", async () => {
    const { id } = await createHabit("Keep details");
    const details = {
      occurrence: 2,
      value: 65,
      unit: "seconds",
      note: "Keep this note",
      source: "timer" as const,
      startedAt: "2026-12-03T12:00:00.000Z",
      endedAt: "2026-12-03T12:01:05.000Z",
      createdAt: updatedAt,
    };
    await save(id, { status: 1 }, { ...details, status: 0.5 });
    await libsqlClient.execute({ sql: "UPDATE habit_logs SET id = ? WHERE habit_id = ? AND occurrence = 2", args: ["legacy-log-id", id] });
    await save(id, { occurrence: 2, status: 1 });
    expect(await read(id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ occurrence: 1, status: 1, value: null, note: null }),
      expect.objectContaining({ ...details, status: 1 }),
    ]));

    await save(id, { occurrence: 2, note: null });
    expect((await read(id)).find((log) => log.occurrence === 2)).toMatchObject({ ...details, status: 1, note: null });
  });

  it("clears only plain misses when excusing one day, and restores saved details on undo", async () => {
    const { id } = await createHabit("Keep excused progress");
    await save(id,
      { occurrence: 1, status: 0 },
      { occurrence: 2, status: 0, note: "Why I missed" },
      { occurrence: 3, status: 0.5, value: 30, unit: "seconds" },
      { occurrence: 4, status: 0, value: 0 },
      { date: "2026-12-04", status: 0 },
    );
    const response = await excuse(request("exceptions", "POST", {
      habitId: id, exception: { startDate: date, endDate: date, kind: "skip" }, clearBareMisses: true,
    }));
    expect(response.status).toBe(201);
    const { exception } = await response.json() as { exception: { id: string; kind: string; startDate: string; endDate: string } };
    expect(exception).toMatchObject({ kind: "skip", startDate: date, endDate: date });
    const afterExcuse = await read(id);
    expect(afterExcuse).toHaveLength(4);
    expect(afterExcuse).toEqual(expect.arrayContaining([
      expect.objectContaining({ date, occurrence: 2, status: 0, note: "Why I missed" }),
      expect.objectContaining({ date, occurrence: 3, status: 0.5, value: 30 }),
      expect.objectContaining({ date, occurrence: 4, status: 0, value: 0 }),
      expect.objectContaining({ date: "2026-12-04", occurrence: 1, status: 0 }),
    ]));
    expect((await unexcuse(request(`exceptions?id=${exception.id}`, "DELETE"))).status).toBe(200);
    expect(await read(id)).toEqual(afterExcuse);
  });

  it("does not clear misses for a planned break or a date range", async () => {
    const { id } = await createHabit("Keep other days");
    await save(id, { status: 0 });
    for (const overrides of [{ kind: "planned_break" }, { endDate: "2026-12-04" }]) {
      const response = await excuse(request("exceptions", "POST", {
        habitId: id, clearBareMisses: true, exception: { startDate: date, endDate: date, kind: "skip", ...overrides },
      }));
      expect(response.status).toBe(400);
    }
    expect(await read(id)).toHaveLength(1);
    expect((await workspaceRepository.listExceptions(fixture.userId)).filter((item) => item.habitId === id)).toHaveLength(0);
  });
});
