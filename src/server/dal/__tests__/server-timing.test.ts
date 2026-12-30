import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-server-timing-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir, userId: "timing-test-user" };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const afterTasks = vi.hoisted(() => [] as Array<(() => unknown) | Promise<unknown>>);
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (task: (() => unknown) | Promise<unknown>) => {
      afterTasks.push(task);
    },
  };
});
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({
        user: { id: fixture.userId },
        session: { userId: fixture.userId },
      }),
    },
  },
}));

import { GET as readBootstrap } from "@/app/api/workspace/bootstrap/route";
import { GET as readLogs, PUT as saveLogs } from "@/app/api/workspace/logs/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { getCollector, runWithServerTiming, type ServerTimingTrace } from "@/server/timing";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, users } from "@/server/db";

const TIMING_HEADER = "X-Workbench-Timing";
const origin = "http://localhost";
const month = "2026-12";
const date = `${month}-03`;
const updatedAt = `${date}T12:02:00.000Z`;

const request = (path: string, method: string, body?: unknown) => new Request(`${origin}/api/workspace/${path}`, {
  method,
  headers: { "content-type": "application/json", [WORKSPACE_SCOPE_HEADER]: fixture.userId },
  body: body === undefined ? undefined : JSON.stringify(body),
});

function traceOf(response: Response): ServerTimingTrace {
  const value = response.headers.get(TIMING_HEADER);
  expect(value).toBeTruthy();
  return JSON.parse(value as string) as ServerTimingTrace;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(users).values({ id: fixture.userId, name: "Timing test", email: "timing@example.test" });
});

beforeEach(() => {
  vi.stubEnv("DAYMARK_SERVER_TIMING", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("opt-in server timing", () => {
  it("omits the timing header when the server env gate is off, even with ?timing=true", async () => {
    const response = await readLogs(request(`logs?month=${month}&timing=true`, "GET"));
    expect(response.status).toBe(200);
    expect(response.headers.get(TIMING_HEADER)).toBeNull();
  });

  it("omits the timing header when the env gate is on but ?timing=true is absent", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const response = await readLogs(request(`logs?month=${month}`, "GET"));
    expect(response.status).toBe(200);
    expect(response.headers.get(TIMING_HEADER)).toBeNull();
  });

  it("reports auth and db steps for the logs read when both env gate and ?timing=true are set", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const response = await readLogs(request(`logs?month=${month}&timing=true`, "GET"));
    expect(response.status).toBe(200);

    const trace = traceOf(response);
    expect(trace.steps).toEqual(expect.any(Array));
    expect(trace.steps.some((step) => step.name === "auth")).toBe(true);
    expect(trace.steps.some((step) => step.name.startsWith("db:"))).toBe(true);
    expect(trace.steps.map((step) => step.name)).toEqual(
      expect.arrayContaining(["auth", "db:listLogs", "db:listLogsForMonth"])
    );
    expect(trace.steps.every((step) => typeof step.ms === "number" && step.ms >= 0)).toBe(true);
    expect(trace.totalMs).toBeGreaterThanOrEqual(0);

    // The timing trace is a debug side channel: the payload is untouched.
    expect(await response.json()).toEqual({ logs: [] });
  });

  it("instruments the granular upsert steps for the logs write", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const habit = await workspaceRepository.createHabit(fixture.userId, {
      name: "Timed habit",
      category: "health",
      color: "#237140",
      order: 0,
      isActive: true,
      kind: "timer",
      targetDurationSeconds: 120,
    });

    const response = await saveLogs(request("logs?timing=true", "PUT", [
      { habitId: habit.id, date, status: 1, updatedAt },
    ]));
    expect(response.status).toBe(200);
    const tasks = afterTasks.splice(0);
    await Promise.all(tasks.map((task) => Promise.resolve(typeof task === "function" ? task() : task)));

    const names = traceOf(response).steps.map((step) => step.name);
    expect(names).toEqual(expect.arrayContaining([
      "auth",
      "db:upsertLogs",
      "db:getUserTimezone",
      "db:upsertLogs:selectHabits",
      "db:upsertLogs:selectExistingBatch",
      "db:upsertLogs:insertBatch",
      "db:upsertLogs:readBackBatch",
      "db:upsertLogs:deleteSnapshots",
    ]));
  });

  it("instruments the bootstrap fan-out when ?timing=true", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const response = await readBootstrap(request("bootstrap?timing=true", "GET"));
    expect(response.status).toBe(200);

    const names = traceOf(response).steps.map((step) => step.name);
    expect(names).toEqual(expect.arrayContaining([
      "auth",
      "db:getBootstrap",
      "db:getProfile",
      "db:listHabits",
      "db:listExceptions",
      "db:listReminders",
      "db:schedulesWithCarryover",
    ]));

    const plain = await readBootstrap(request("bootstrap", "GET"));
    expect(plain.status).toBe(200);
    expect(plain.headers.get(TIMING_HEADER)).toBeNull();
  });

  it("measures totalMs around the whole handler rather than summing steps", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const response = await readLogs(request(`logs?month=${month}&timing=true`, "GET"));
    const trace = traceOf(response);
    const slowestStep = Math.max(0, ...trace.steps.map((step) => step.ms));
    // totalMs covers handler work outside timed() too (parsing, scoping, serialization),
    // so it can never be smaller than the slowest measured step.
    expect(trace.totalMs).toBeGreaterThanOrEqual(slowestStep);
  });
});

describe("runWithServerTiming", () => {
  it("passes the response through untouched when the env gate is on but ?timing=true is absent", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const handler = vi.fn(async () => new Response("ok"));
    const wrapped = runWithServerTiming(handler);
    const response = await wrapped(new Request(`${origin}/api/workspace/logs?month=${month}`));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(response.headers.get(TIMING_HEADER)).toBeNull();
    expect(getCollector()).toBeNull();
  });

  it("passes the response through untouched when ?timing=true is requested but the env gate is off", async () => {
    const handler = vi.fn(async () => new Response("ok"));
    const wrapped = runWithServerTiming(handler);
    const response = await wrapped(new Request(`${origin}/api/workspace/logs?month=${month}&timing=true`));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(response.headers.get(TIMING_HEADER)).toBeNull();
    expect(getCollector()).toBeNull();
  });

  it("records totalMs from the handler duration, not from untimed gaps", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const wrapped = runWithServerTiming(async () => {
      // Work that no timed() call wraps: only the handler clock can see it.
      const until = performance.now() + 20;
      while (performance.now() < until) {
        /* deliberately busy */
      }
      return new Response("ok");
    });

    const response = await wrapped(new Request(`${origin}/api/workspace/logs?timing=true`));
    const trace = JSON.parse(response.headers.get(TIMING_HEADER) as string) as ServerTimingTrace;
    expect(trace.steps).toEqual([]);
    expect(trace.totalMs).toBeGreaterThanOrEqual(15);
  });

  it("leaves no collector behind once the timed request finishes", async () => {
    vi.stubEnv("DAYMARK_SERVER_TIMING", "true");
    const wrapped = runWithServerTiming(async () => {
      expect(getCollector()).not.toBeNull();
      return new Response("ok");
    });
    await wrapped(new Request(`${origin}/api/workspace/logs?timing=true`));
    expect(getCollector()).toBeNull();
  });
});
