import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-new-year-cron-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return { dir };
});

vi.mock("@/server/campaign-push", () => ({
  deliverDueNewYearPush: vi.fn(async () => ({
    delivered: 1,
    skipped: 2,
    status: "ok",
  })),
}));

import { GET as getNewYearCron } from "@/app/api/cron/new-year/route";
import { deliverDueNewYearPush } from "@/server/campaign-push";
import { db, libsqlClient } from "@/server/db";

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.mocked(deliverDueNewYearPush).mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("GET /api/cron/new-year", () => {
  it("rejects a missing or invalid cron secret", async () => {
    const unauthorized = await getNewYearCron(new Request("http://localhost/api/cron/new-year"));
    expect(unauthorized.status).toBe(401);
    expect(deliverDueNewYearPush).not.toHaveBeenCalled();

    const wrong = await getNewYearCron(
      new Request("http://localhost/api/cron/new-year", {
        headers: { authorization: "Bearer wrong" },
      })
    );
    expect(wrong.status).toBe(401);
  });

  it("runs the dispatcher with a valid cron secret", async () => {
    const response = await getNewYearCron(
      new Request("http://localhost/api/cron/new-year", {
        headers: { authorization: "Bearer cron-secret" },
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      delivered: 1,
      skipped: 2,
      status: "ok",
    });
    expect(deliverDueNewYearPush).toHaveBeenCalledTimes(1);
  });
});
