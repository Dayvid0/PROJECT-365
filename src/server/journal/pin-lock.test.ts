import { beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  connection: null as Awaited<
    ReturnType<typeof import("@/server/db/client")["createDbConnection"]>
  > | null,
  routeUserId: "pin-route-user",
  passwordOk: true,
}));

vi.mock("@/server/db", async () => {
  const nodeFs = await import("node:fs");
  const nodePath = await import("node:path");
  const { createDbConnection } = await import("@/server/db/client");

  const connection = createDbConnection({ url: ":memory:" });
  const migrationsDir = nodePath.resolve(process.cwd(), "drizzle");
  const migrations = nodeFs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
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
  return { db: connection.db, dbConnection: connection, libsqlClient: connection.client };
});

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () =>
        testState.routeUserId
          ? {
              user: {
                id: testState.routeUserId,
                email: `${testState.routeUserId}@example.test`,
              },
              session: { userId: testState.routeUserId },
            }
          : null,
      verifyPassword: async ({ body }: { body: { password?: string } }) => ({
        status: testState.passwordOk && body.password === "correct-password",
      }),
    },
  },
}));

import { NextResponse } from "next/server";
import { users } from "@/server/db/schema";
import {
  PIN_COOKIE_NAME,
  PIN_LOCK_MINUTES_LONG,
  PIN_LOCK_MINUTES_SHORT,
  assertJournalUnlocked,
  clearUnlockCookie,
  ensureJournalSettingsRow,
  getJournalLockStatus,
  getJournalSettingsRow,
  hashPin,
  isUnlockCookieValid,
  recordPinFailure,
  refreshUnlockCookie,
  removeJournalPin,
  setJournalLockTimeout,
  setJournalPin,
  setUnlockCookie,
  signUnlockToken,
  unlockWithPin,
  verifyPin,
  verifyUnlockToken,
} from "@/server/journal/pin-lock";
import { GET as getLockStatus, POST as actOnLock, PUT as putLock, DELETE as deleteLock } from "@/app/api/workspace/journal/lock/route";
import { GET as listJournal } from "@/app/api/workspace/journal/route";
import { GET as getJournalSettings } from "@/app/api/workspace/journal/settings/route";

const usersToCreate = [
  "pin-db-hash",
  "pin-db-token",
  "pin-db-lockout",
  "pin-db-reset",
  "pin-route-user",
  "pin-route-recover",
];

beforeAll(async () => {
  const db = testState.connection!.db;
  const now = new Date();
  await db.insert(users).values(
    usersToCreate.map((id) => ({
      id,
      name: id,
      email: `${id}@example.test`,
      emailVerified: false,
      image: null,
      timezone: "UTC",
      createdAt: now,
      updatedAt: now,
    })),
  );
});

function requestWithCookie(cookie?: string): Request {
  return new Request("http://localhost/api/workspace/journal", {
    headers: cookie ? { cookie } : {},
  });
}

describe("journal PIN hashing and tokens", () => {
  it("hashes PINs with scrypt and a 16-byte salt and verifies in constant time", () => {
    const hashed = hashPin("1234");
    const parts = hashed.split("$");
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe("scrypt");
    expect(parts[1]).toHaveLength(32);
    expect(parts[2]).toHaveLength(128);
    expect(verifyPin("1234", hashed)).toBe(true);
    expect(verifyPin("4321", hashed)).toBe(false);
    expect(verifyPin("1234", hashPin("1234"))).toBe(true);
    expect(hashPin("1234")).not.toBe(hashed);
    expect(verifyPin("1234", null)).toBe(false);
    expect(verifyPin("1234", "not-a-valid-hash")).toBe(false);
  });

  it("signs and verifies HMAC unlock tokens with user binding and expiry", () => {
    process.env.JOURNAL_UNLOCK_SECRET = "pin-lock-test-secret";
    const now = 1_800_000_000_000;
    const token = signUnlockToken("pin-db-token", 5, now);
    expect(verifyUnlockToken(token, "pin-db-token", now + 1)).toMatchObject({
      userId: "pin-db-token",
      exp: now + 5 * 60_000,
    });
    expect(verifyUnlockToken(token, "other-user", now + 1)).toBeNull();
    expect(verifyUnlockToken(token, "pin-db-token", now + 5 * 60_000)).toBeNull();
    expect(verifyUnlockToken(`${token}x`, "pin-db-token", now + 1)).toBeNull();
    expect(verifyUnlockToken("garbage", "pin-db-token", now + 1)).toBeNull();
    expect(verifyUnlockToken(null, "pin-db-token", now + 1)).toBeNull();
  });

  it("sets HttpOnly cookies and refreshes rolling TTL for valid unlock cookies", async () => {
    const userId = "pin-db-token";
    const now = 1_800_000_000_000;
    const token = signUnlockToken(userId, 5, now);
    const valid = requestWithCookie(`${PIN_COOKIE_NAME}=${token}`);
    expect(isUnlockCookieValid(userId, valid, now + 1_000)).toBe(true);
    const response = NextResponse.json({ ok: true });
    setUnlockCookie(response, userId, 5, now);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain(
      `Max-Age=${5 * 60}`,
    );
    const cleared = clearUnlockCookie(NextResponse.json({ ok: true }));
    expect(cleared.headers.get("set-cookie")).toContain("Max-Age=0");

    await setJournalPin(userId, "1234", new Date(now));
    const refreshed = await refreshUnlockCookie(
      NextResponse.json({ ok: true }),
      userId,
      valid,
      now + 4 * 60_000,
    );
    const rawCookie = refreshed.headers.get("set-cookie") ?? "";
    const match = new RegExp(`${PIN_COOKIE_NAME}=([^;]+)`).exec(rawCookie);
    expect(match?.[1]).toBeTruthy();
    const issued = match?.[1] ?? "";
    expect(verifyUnlockToken(issued, userId, now + 4 * 60_000 + 1_000)).not.toBeNull();
    expect(verifyUnlockToken(issued, userId, now + 9 * 60_000)).toBeNull();
    await removeJournalPin(userId, new Date(now));
  });
});

describe("journal PIN lockout and settings state", () => {
  it("locks for 5 minutes at 5 failures, 15 minutes at 10, and resets on success", async () => {
    const userId = "pin-db-lockout";
    const base = 1_800_100_000_000;
    await setJournalPin(userId, "1234", new Date(base));

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const result = await unlockWithPin(userId, "0000", base);
      expect(result).toMatchObject({
        ok: false,
        reason: "INVALID_PIN",
        failures: attempt,
        lockedOut: false,
      });
    }
    const fifth = await unlockWithPin(userId, "0000", base);
    expect(fifth).toMatchObject({
      ok: false,
      reason: "INVALID_PIN",
      failures: 5,
      lockedOut: true,
      retryAfterSeconds: PIN_LOCK_MINUTES_SHORT * 60,
    });
    const blocked = await unlockWithPin(userId, "1234", base + 1_000);
    expect(blocked).toMatchObject({
      ok: false,
      reason: "LOCKED_OUT",
      retryAfterSeconds: PIN_LOCK_MINUTES_SHORT * 60 - 1,
    });

    let time = base + (PIN_LOCK_MINUTES_SHORT + 1) * 60_000;
    for (let attempt = 6; attempt <= 10; attempt += 1) {
      const result = await unlockWithPin(userId, "0000", time);
      expect(result.ok).toBe(false);
      if (attempt === 10 && !result.ok && result.reason === "INVALID_PIN") {
        expect(result.failures).toBe(10);
        expect(result.lockedOut).toBe(true);
        expect(result.retryAfterSeconds).toBe(PIN_LOCK_MINUTES_LONG * 60);
      }
      time += (PIN_LOCK_MINUTES_SHORT + 1) * 60_000;
    }
    const longBlocked = await unlockWithPin(
      userId,
      "1234",
      time - (PIN_LOCK_MINUTES_SHORT + 1) * 60_000 + 60_000,
    );
    expect(longBlocked).toMatchObject({ ok: false, reason: "LOCKED_OUT" });

    await setJournalLockTimeout(userId, 7);
    const afterExpiry = await unlockWithPin(
      userId,
      "1234",
      time + PIN_LOCK_MINUTES_LONG * 60_000,
    );
    expect(afterExpiry).toEqual({ ok: true, lockTimeoutMinutes: 7 });
    const row = await getJournalSettingsRow(userId);
    expect(row?.pinFailedAttempts).toBe(0);
    expect(row?.pinLockedUntil).toBeNull();
  });

  it("resets failure counters on a successful unlock before lockout", async () => {
    const userId = "pin-db-reset";
    const now = 1_800_200_000_000;
    await setJournalPin(userId, "2468", new Date(now));
    await unlockWithPin(userId, "0000", now);
    await unlockWithPin(userId, "0000", now);
    expect((await getJournalSettingsRow(userId))?.pinFailedAttempts).toBe(2);
    await expect(unlockWithPin(userId, "2468", now)).resolves.toEqual({
      ok: true,
      lockTimeoutMinutes: 5,
    });
    expect((await getJournalSettingsRow(userId))?.pinFailedAttempts).toBe(0);
    const failure = await recordPinFailure(userId, now);
    expect(failure.failures).toBe(1);
    await removeJournalPin(userId, new Date(now));
    expect((await ensureJournalSettingsRow(userId, new Date(now))).pinHash).toBeNull();
  });

  it("gates data endpoints with 423 while leaving lock status/settings exempt", async () => {
    const userId = "pin-route-user";
    const now = 1_800_300_000_000;
    await setJournalPin(userId, "1234", new Date(now));
    await setJournalLockTimeout(userId, 9);

    const locked = await assertJournalUnlocked(
      userId,
      requestWithCookie(),
      now,
    );
    expect(locked?.status).toBe(423);
    await expect(locked!.json()).resolves.toMatchObject({
      code: "JOURNAL_LOCKED",
      lockTimeoutMinutes: 9,
    });

    const token = signUnlockToken(userId, 9, now);
    const unlocked = await assertJournalUnlocked(
      userId,
      requestWithCookie(`${PIN_COOKIE_NAME}=${token}`),
      now + 1_000,
    );
    expect(unlocked).toBeNull();

    const status = await getJournalLockStatus(
      userId,
      requestWithCookie(),
      now,
    );
    expect(status).toMatchObject({ hasPin: true, locked: true });
    await removeJournalPin(userId, new Date(now));
  });

  it("enforces the gate through journal data routes and exempts lock/settings", async () => {
    const userId = testState.routeUserId;
    const now = new Date();
    await setJournalPin(userId, "1234", now);
    await setJournalLockTimeout(userId, 5);

    const blocked = await listJournal(requestWithCookie());
    expect(blocked.status).toBe(423);
    await expect(blocked.json()).resolves.toMatchObject({
      code: "JOURNAL_LOCKED",
      lockTimeoutMinutes: 5,
    });

    const settingsResponse = await getJournalSettings(requestWithCookie());
    expect(settingsResponse.status).toBe(200);
    await expect(settingsResponse.json()).resolves.toMatchObject({
      settings: { hasPin: true },
    });

    const statusResponse = await getLockStatus(requestWithCookie());
    expect(statusResponse.status).toBe(200);
    await expect(statusResponse.json()).resolves.toMatchObject({
      hasPin: true,
      locked: true,
      status: { hasPin: true, locked: true },
      lock: { hasPin: true, locked: true },
    });

    const wrong = await actOnLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin: "0000" }),
      }),
    );
    expect(wrong.status).toBe(401);
    await expect(wrong.json()).resolves.toMatchObject({ code: "INVALID_PIN" });

    const correct = await actOnLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin: "1234" }),
      }),
    );
    expect(correct.status).toBe(200);
    const rawCookie = correct.headers.get("set-cookie") ?? "";
    const match = new RegExp(`${PIN_COOKIE_NAME}=([^;]+)`).exec(rawCookie);
    expect(match?.[1]).toBeTruthy();
    const allowed = await listJournal(
      requestWithCookie(`${PIN_COOKIE_NAME}=${match?.[1] ?? ""}`),
    );
    expect(allowed.status).toBe(200);
    await expect(allowed.json()).resolves.toMatchObject({ entries: [] });

    const lockNow = await actOnLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "lock" }),
      }),
    );
    expect(lockNow.status).toBe(200);
    expect(lockNow.headers.get("set-cookie")).toContain("Max-Age=0");

    const removed = await deleteLock(requestWithCookie());
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toMatchObject({ hasPin: false });
    const afterRemove = await listJournal(requestWithCookie());
    expect(afterRemove.status).toBe(200);
  });

  it("sets a PIN via PUT and recovers with password verification plus explicit confirm", async () => {
    const userId = "pin-route-recover";
    testState.routeUserId = userId;
    const put = await putLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin: "4321", confirmPin: "4321" }),
      }),
    );
    expect(put.status).toBe(200);
    await expect(put.json()).resolves.toMatchObject({ hasPin: true });

    const noConfirm = await actOnLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "recover",
          password: "correct-password",
        }),
      }),
    );
    expect(noConfirm.status).toBe(400);

    const wrongPassword = await actOnLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "recover",
          password: "wrong-password",
          confirm: true,
        }),
      }),
    );
    expect(wrongPassword.status).toBe(401);
    await expect(wrongPassword.json()).resolves.toMatchObject({
      code: "INVALID_PASSWORD",
    });
    expect((await getJournalSettingsRow(userId))?.pinHash).not.toBeNull();

    testState.passwordOk = true;
    const recovered = await actOnLock(
      new Request("http://localhost/api/workspace/journal/lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "recover",
          password: "correct-password",
          confirm: true,
        }),
      }),
    );
    expect(recovered.status).toBe(200);
    await expect(recovered.json()).resolves.toMatchObject({
      ok: true,
      recovered: true,
      hasPin: false,
    });
    expect((await getJournalSettingsRow(userId))?.pinHash).toBeNull();
    testState.routeUserId = "pin-route-user";
  });
});
