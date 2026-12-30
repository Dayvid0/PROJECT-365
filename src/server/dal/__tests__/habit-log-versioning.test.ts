import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-log-versioning-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir, userId: "log-versioning-user" };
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

import { GET as readLogs, PUT as saveLogs } from "@/app/api/workspace/logs/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { addDays, latestAllowedLogDate } from "@/domain/schedule";
import type { HabitLog, UpsertLogResult } from "@/domain/types";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { db, libsqlClient, users } from "@/server/db";

const origin = "http://localhost";
const request = (path: string, method: string, body?: unknown) => new Request(`${origin}/api/workspace/${path}`, {
  method,
  headers: { "content-type": "application/json", [WORKSPACE_SCOPE_HEADER]: fixture.userId },
  body: body === undefined ? undefined : JSON.stringify(body),
});

async function put(logs: unknown[]) {
  const response = await saveLogs(request("logs", "PUT", logs));
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function readMonth(month: string) {
  const response = await readLogs(request(`logs?month=${month}`, "GET"));
  expect(response.status).toBe(200);
  const { logs } = await response.json() as { logs: HabitLog[] };
  return logs;
}

let habitId = "";

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(users).values({
    id: fixture.userId, name: "Versioning test", email: "versioning@example.test", timezone: "Africa/Kampala",
  });
  const habit = await workspaceRepository.createHabit(fixture.userId, {
    name: "Versioned habit", category: "health", color: "#237140", order: 0, isActive: true, kind: "check_in",
  });
  habitId = habit.id;
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("habit log versioning and conflict outcomes", () => {
  const base = () => ({ habitId, date: "2026-12-05", occurrence: 1 });
  const outcomes = (body: { results?: UpsertLogResult[] }) => body.results ?? [];

  it("applies a first write at version 1 and reports it", async () => {
    const { status, body } = await put([{ ...base(), status: 1, updatedAt: "2026-12-05T08:00:00.000Z" }]);
    expect(status).toBe(200);
    expect(outcomes(body)[0]?.outcome).toBe("applied");
    expect(outcomes(body)[0]?.log?.version).toBe(1);
  });

  it("exact replay is unchanged and does not bump the version", async () => {
    const { status, body } = await put([{ ...base(), status: 1, updatedAt: "2026-12-05T08:00:00.000Z" }]);
    expect(status).toBe(200);
    expect(outcomes(body)[0]?.outcome).toBe("unchanged");
    expect(outcomes(body)[0]?.log?.version).toBe(1);
    const rows = (await readMonth("2026-12")).filter((l) => l.date === "2026-12-05");
    expect(rows).toHaveLength(1);
  });

  it("a write based on the current version applies and bumps it", async () => {
    const { status, body } = await put([{ ...base(), status: 0, baseVersion: 1, updatedAt: "2026-12-05T09:00:00.000Z" }]);
    expect(status).toBe(200);
    expect(outcomes(body)[0]?.outcome).toBe("applied");
    expect(outcomes(body)[0]?.log?.version).toBe(2);
    expect(outcomes(body)[0]?.log?.status).toBe(0);
  });

  it("a stale baseVersion does not overwrite a newer row and reports stale with the current row", async () => {
    const { status, body } = await put([{ ...base(), status: 1, baseVersion: 1, updatedAt: "2026-12-05T10:00:00.000Z" }]);
    expect(status).toBe(200);
    expect(outcomes(body)[0]?.outcome).toBe("stale");
    expect(outcomes(body)[0]?.log?.version).toBe(2);
    expect(outcomes(body)[0]?.log?.status).toBe(0);
    const rows = (await readMonth("2026-12")).filter((l) => l.date === "2026-12-05");
    expect(rows[0]?.status).toBe(0);
    expect(rows[0]?.version).toBe(2);
  });

  it("old clients without baseVersion: older updatedAt is stale, newer applies", async () => {
    const stale = await put([{ ...base(), status: 1, updatedAt: "2026-12-05T08:30:00.000Z" }]);
    expect(outcomes(stale.body)[0]?.outcome).toBe("stale");
    const fresh = await put([{ ...base(), status: 1, updatedAt: "2026-12-05T11:00:00.000Z" }]);
    expect(outcomes(fresh.body)[0]?.outcome).toBe("applied");
    expect(outcomes(fresh.body)[0]?.log?.version).toBe(3);
  });

  it("clamps far-future client timestamps instead of storing them", async () => {
    const { body } = await put([{ ...base(), status: 0.5, updatedAt: "2099-01-01T00:00:00.000Z" }]);
    expect(outcomes(body)[0]?.outcome).toBe("applied");
    const stored = new Date(outcomes(body)[0]?.log?.updatedAt ?? "").getTime();
    expect(stored).toBeLessThanOrEqual(Date.now() + 6 * 60_000);
  });

  it("rejects future-dated logs beyond today in the user's timezone", async () => {
    const today = latestAllowedLogDate("Africa/Kampala");
    const tomorrow = addDays(today, 1);
    const accepted = await put([{ habitId, date: today, occurrence: 1, status: 1, updatedAt: new Date().toISOString() }]);
    expect(accepted.status).toBe(200);
    const near = await put([{ habitId, date: tomorrow, occurrence: 1, status: 1, updatedAt: new Date().toISOString() }]);
    expect(near.status).toBe(400);
    const far = await put([{ habitId, date: "2099-01-01", occurrence: 1, status: 1, updatedAt: "2026-12-05T08:00:00.000Z" }]);
    expect(far.status).toBe(400);
  });
});
