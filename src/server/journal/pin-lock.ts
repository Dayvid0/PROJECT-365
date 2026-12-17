import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { journalSettings, type JournalSettingsRow } from "@/server/db/schema";
import type { JournalLockStatus } from "@/domain/journal";

export const PIN_COOKIE_NAME = "ethos_journal_unlock";
export const PIN_MAX_ATTEMPTS_BEFORE_LOCK = 5;
export const PIN_LOCK_MINUTES_SHORT = 5;
export const PIN_LOCK_MINUTES_LONG = 15;
const DEFAULT_LOCK_TIMEOUT_MINUTES = 5;
const SCRYPT_KEYLEN = 64;

function normalizeTimeoutMinutes(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LOCK_TIMEOUT_MINUTES;
  return Math.min(240, Math.max(1, Math.round(value)));
}

/** Hash a journal PIN as `scrypt$<16-byte salt hex>$<scrypt hash hex>`. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

/** Constant-time verification of a PIN against the stored scrypt hash. */
export function verifyPin(pin: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = parts[1];
  const hashHex = parts[2];
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(pin, salt, SCRYPT_KEYLEN);
    if (expected.length !== actual.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function getJournalSettingsRow(userId: string): Promise<JournalSettingsRow | null> {
  const [row] = await db
    .select()
    .from(journalSettings)
    .where(eq(journalSettings.userId, userId))
    .limit(1);
  return row ?? null;
}

/** Lazily create a user's settings row; default values mirror migration 0036. */
export async function ensureJournalSettingsRow(
  userId: string,
  now: Date = new Date(),
): Promise<JournalSettingsRow> {
  const existing = await getJournalSettingsRow(userId);
  if (existing) return existing;
  await db
    .insert(journalSettings)
    .values({ userId, updatedAt: now })
    .onConflictDoNothing();
  const created = await getJournalSettingsRow(userId);
  if (!created) throw new Error("Journal settings could not be initialized.");
  return created;
}

function unlockSecret(): string {
  const secret =
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    process.env.JOURNAL_UNLOCK_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim();
  return secret || "ethos-journal-unlock-fallback-secret";
}

interface UnlockTokenPayload {
  userId: string;
  exp: number;
}

/** Sign a short-lived unlock payload with HMAC-SHA256. `exp` is epoch ms. */
export function signUnlockToken(
  userId: string,
  timeoutMinutes: number = DEFAULT_LOCK_TIMEOUT_MINUTES,
  now: number = Date.now(),
): string {
  const ttlMinutes = normalizeTimeoutMinutes(timeoutMinutes);
  const payload: UnlockTokenPayload = {
    userId,
    exp: now + ttlMinutes * 60_000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", unlockSecret()).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

/** Validate signature, user binding, and expiry of an unlock token. */
export function verifyUnlockToken(
  token: string | null | undefined,
  userId: string,
  now: number = Date.now(),
): UnlockTokenPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const encoded = parts[0];
  const signature = parts[1];
  if (!encoded || !signature) return null;
  const expected = createHmac("sha256", unlockSecret()).update(encoded).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const { userId: tokenUserId, exp } = parsed as Partial<UnlockTokenPayload>;
  if (tokenUserId !== userId) return null;
  if (typeof exp !== "number" || !Number.isFinite(exp) || exp <= now) return null;
  return { userId: tokenUserId, exp };
}

export function readCookieFromRequest(
  request: Request,
  name: string = PIN_COOKIE_NAME,
): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex < 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const raw = trimmed.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function unlockCookieOptions(timeoutMinutes: number) {
  const ttlMinutes = normalizeTimeoutMinutes(timeoutMinutes);
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.round(ttlMinutes * 60),
  };
}

export function setUnlockCookie(
  response: NextResponse,
  userId: string,
  timeoutMinutes: number,
  now: number = Date.now(),
): NextResponse {
  const ttlMinutes = normalizeTimeoutMinutes(timeoutMinutes);
  response.cookies.set(
    PIN_COOKIE_NAME,
    signUnlockToken(userId, ttlMinutes, now),
    unlockCookieOptions(ttlMinutes),
  );
  return response;
}

export function clearUnlockCookie(response: NextResponse): NextResponse {
  response.cookies.set(PIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}

function hasValidUnlockCookie(userId: string, request: Request, now: number): boolean {
  return verifyUnlockToken(readCookieFromRequest(request), userId, now) !== null;
}

/**
 * Rolling-TTL refresh: when a valid unlock cookie is present and a PIN is set,
 * re-issue it with a fresh expiry based on the user's lockTimeoutMinutes.
 */
export async function refreshUnlockCookie(
  response: NextResponse,
  userId: string,
  request: Request,
  now: number = Date.now(),
): Promise<NextResponse> {
  const row = await getJournalSettingsRow(userId);
  if (!row?.pinHash) return response;
  if (!hasValidUnlockCookie(userId, request, now)) return response;
  return setUnlockCookie(response, userId, row.lockTimeoutMinutes, now);
}

export interface JournalPinFailureState {
  failures: number;
  lockedOut: boolean;
  lockedUntil: string | null;
  retryAfterSeconds: number;
}

function lockDurationMs(failures: number): number {
  if (failures >= 10) return PIN_LOCK_MINUTES_LONG * 60_000;
  if (failures >= PIN_MAX_ATTEMPTS_BEFORE_LOCK) return PIN_LOCK_MINUTES_SHORT * 60_000;
  return 0;
}

/** Record a wrong PIN attempt; locks for 5m at 5+ failures and 15m at 10+. */
export async function recordPinFailure(
  userId: string,
  now: number = Date.now(),
): Promise<JournalPinFailureState> {
  const row = await ensureJournalSettingsRow(userId, new Date(now));
  const failures = row.pinFailedAttempts + 1;
  const lockMs = lockDurationMs(failures);
  const lockedUntil = lockMs > 0 ? new Date(now + lockMs) : null;
  await db
    .update(journalSettings)
    .set({
      pinFailedAttempts: failures,
      pinLockedUntil: lockedUntil,
      updatedAt: new Date(now),
    })
    .where(eq(journalSettings.userId, userId));
  return {
    failures,
    lockedOut: lockedUntil !== null,
    lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
    retryAfterSeconds: lockedUntil
      ? Math.max(1, Math.ceil((lockedUntil.getTime() - now) / 1000))
      : 0,
  };
}

export async function clearPinFailures(
  userId: string,
  now: number = Date.now(),
): Promise<void> {
  await ensureJournalSettingsRow(userId, new Date(now));
  await db
    .update(journalSettings)
    .set({ pinFailedAttempts: 0, pinLockedUntil: null, updatedAt: new Date(now) })
    .where(eq(journalSettings.userId, userId));
}

export type UnlockPinResult =
  | { ok: true; lockTimeoutMinutes: number }
  | { ok: false; reason: "NO_PIN"; lockTimeoutMinutes: number }
  | {
      ok: false;
      reason: "LOCKED_OUT";
      retryAfterSeconds: number;
      lockedUntil: string | null;
      lockTimeoutMinutes: number;
      failures: number;
    }
  | {
      ok: false;
      reason: "INVALID_PIN";
      failures: number;
      attemptsRemaining: number;
      lockedOut: boolean;
      lockedUntil: string | null;
      retryAfterSeconds: number;
      lockTimeoutMinutes: number;
    };

/** Verify a PIN, applying lockout on failures and clearing state on success. */
export async function unlockWithPin(
  userId: string,
  pin: string,
  now: number = Date.now(),
): Promise<UnlockPinResult> {
  const row = await ensureJournalSettingsRow(userId, new Date(now));
  const lockTimeoutMinutes = normalizeTimeoutMinutes(row.lockTimeoutMinutes);
  if (!row.pinHash) {
    return { ok: false, reason: "NO_PIN", lockTimeoutMinutes };
  }
  if (row.pinLockedUntil && row.pinLockedUntil.getTime() > now) {
    return {
      ok: false,
      reason: "LOCKED_OUT",
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((row.pinLockedUntil.getTime() - now) / 1000),
      ),
      lockedUntil: row.pinLockedUntil.toISOString(),
      lockTimeoutMinutes,
      failures: row.pinFailedAttempts,
    };
  }
  if (verifyPin(pin, row.pinHash)) {
    await db
      .update(journalSettings)
      .set({ pinFailedAttempts: 0, pinLockedUntil: null, updatedAt: new Date(now) })
      .where(eq(journalSettings.userId, userId));
    return { ok: true, lockTimeoutMinutes };
  }
  const failure = await recordPinFailure(userId, now);
  return {
    ok: false,
    reason: "INVALID_PIN",
    failures: failure.failures,
    attemptsRemaining: Math.max(0, PIN_MAX_ATTEMPTS_BEFORE_LOCK - failure.failures),
    lockedOut: failure.lockedOut,
    lockedUntil: failure.lockedUntil,
    retryAfterSeconds: failure.retryAfterSeconds,
    lockTimeoutMinutes,
  };
}

export async function setJournalPin(
  userId: string,
  pin: string,
  now: Date = new Date(),
): Promise<JournalSettingsRow> {
  await ensureJournalSettingsRow(userId, now);
  await db
    .update(journalSettings)
    .set({
      pinHash: hashPin(pin),
      pinFailedAttempts: 0,
      pinLockedUntil: null,
      updatedAt: now,
    })
    .where(eq(journalSettings.userId, userId));
  const row = await getJournalSettingsRow(userId);
  if (!row) throw new Error("Journal settings could not be initialized.");
  return row;
}

export async function removeJournalPin(userId: string, now: Date = new Date()): Promise<void> {
  await ensureJournalSettingsRow(userId, now);
  await db
    .update(journalSettings)
    .set({ pinHash: null, pinFailedAttempts: 0, pinLockedUntil: null, updatedAt: now })
    .where(eq(journalSettings.userId, userId));
}

export async function setJournalLockTimeout(
  userId: string,
  lockTimeoutMinutes: number,
  now: Date = new Date(),
): Promise<void> {
  const timeout = normalizeTimeoutMinutes(lockTimeoutMinutes);
  await ensureJournalSettingsRow(userId, now);
  await db
    .update(journalSettings)
    .set({ lockTimeoutMinutes: timeout, updatedAt: now })
    .where(eq(journalSettings.userId, userId));
}

export function isUnlockCookieValid(
  userId: string,
  request: Request,
  now: number = Date.now(),
): boolean {
  return hasValidUnlockCookie(userId, request, now);
}

/**
 * Server-side PIN lock gate for journal data endpoints. Returns null when the
 * user has no PIN or has a valid signed unlock cookie; otherwise a 423 response.
 */
export async function assertJournalUnlocked(
  userId: string,
  request: Request,
  now: number = Date.now(),
): Promise<NextResponse | null> {
  const row = await getJournalSettingsRow(userId);
  if (!row?.pinHash) return null;
  if (hasValidUnlockCookie(userId, request, now)) return null;
  const lockTimeoutMinutes = normalizeTimeoutMinutes(row.lockTimeoutMinutes);
  return NextResponse.json(
    {
      error: "Journal is locked",
      code: "JOURNAL_LOCKED",
      lockTimeoutMinutes,
    },
    { status: 423 },
  );
}

/** Current lock status for the lock status endpoint. */
export async function getJournalLockStatus(
  userId: string,
  request: Request,
  now: number = Date.now(),
): Promise<JournalLockStatus> {
  const row = await getJournalSettingsRow(userId);
  const hasPin = Boolean(row?.pinHash);
  const lockTimeoutMinutes = normalizeTimeoutMinutes(row?.lockTimeoutMinutes);
  const cookieValid = hasPin ? hasValidUnlockCookie(userId, request, now) : false;
  const lockStillActive =
    row?.pinLockedUntil != null && row.pinLockedUntil.getTime() > now;
  return {
    hasPin,
    locked: hasPin && !cookieValid,
    lockTimeoutMinutes,
    pinLockedUntil:
      lockStillActive && row?.pinLockedUntil
        ? row.pinLockedUntil.toISOString()
        : null,
    pinFailedAttempts: row?.pinFailedAttempts ?? 0,
    ...(lockStillActive && row?.pinLockedUntil
      ? {
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((row.pinLockedUntil.getTime() - now) / 1000),
          ),
        }
      : {}),
  };
}
