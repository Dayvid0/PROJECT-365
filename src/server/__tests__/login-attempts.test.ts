import { rmSync } from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Real migrations against a throwaway file DB (same pattern as the usage tests).
const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/daymark-lockout-`);
  process.env.TURSO_DATABASE_URL = `file:${dir}/test.db`;
  return { dir };
});

import { db, libsqlClient as client } from "@/server/db";
import {
  clearLoginFailures,
  getLoginLock,
  LOGIN_LOCK_MS,
  LOGIN_MAX_FAILURES,
  recordLoginFailure,
} from "@/server/dal/login-attempts";

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve("drizzle") });
});

beforeEach(async () => {
  await client.execute("DELETE FROM login_attempts");
});

afterAll(() => {
  client.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("per-account login lockout", () => {
  it("locks after the threshold, stays locked for existing and unknown emails alike", async () => {
    const now = Date.now();
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) {
      expect((await recordLoginFailure("victim@example.test", now)).locked).toBe(false);
    }
    expect((await getLoginLock("victim@example.test", now)).locked).toBe(false);

    const fifth = await recordLoginFailure("victim@example.test", now);
    expect(fifth.locked).toBe(true);
    expect(fifth.retryAfterSeconds).toBeGreaterThan(0);
    expect(fifth.retryAfterSeconds).toBeLessThanOrEqual(LOGIN_LOCK_MS / 1000);

    const lock = await getLoginLock("victim@example.test", now + 1000);
    expect(lock.locked).toBe(true);
    expect(lock.retryAfterSeconds).toBeLessThanOrEqual(LOGIN_LOCK_MS / 1000 - 1);

    // Unknown addresses get the same treatment (no existence signal).
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      await recordLoginFailure("ghost@example.test", now);
    }
    expect((await getLoginLock("ghost@example.test", now)).locked).toBe(true);
  });

  it("expires the lock and resets the counter, and success clears failures", async () => {
    const now = Date.now();
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      await recordLoginFailure("user@example.test", now);
    }
    expect((await getLoginLock("user@example.test", now)).locked).toBe(true);

    const after = now + LOGIN_LOCK_MS + 1000;
    expect((await getLoginLock("user@example.test", after)).locked).toBe(false);
    // Counter was reset by expiry: one new failure does not re-lock.
    expect((await recordLoginFailure("user@example.test", after)).locked).toBe(false);

    await clearLoginFailures("user@example.test");
    const rows = (await client.execute("SELECT failures FROM login_attempts WHERE email = 'user@example.test'")).rows;
    expect(rows).toHaveLength(0);
  });
});
