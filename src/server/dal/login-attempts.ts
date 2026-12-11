import { eq, lt } from "drizzle-orm";
import { db } from "@/server/db";
import { loginAttempts } from "@/server/db/schema";

/** Consecutive failed sign-ins that trigger an account lock. */
export const LOGIN_MAX_FAILURES = 5;
/** Lock duration once the threshold is reached. */
export const LOGIN_LOCK_MS = 15 * 60_000;
const RETENTION_MS = 7 * 86_400_000;

export function normalizeLoginEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function pruneStaleAttempts(now: number): Promise<void> {
  await db.delete(loginAttempts).where(lt(loginAttempts.updatedAt, new Date(now - RETENTION_MS)));
}

/**
 * Current lock state for an email. An expired lock lazily resets the counter
 * so the next attempt starts fresh. Storage failures fail open (no lock) —
 * IP rate limiting still applies upstream in Better Auth.
 */
export async function getLoginLock(
  email: string,
  now: number = Date.now(),
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  try {
    const [row] = await db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.email, email))
      .limit(1);
    if (!row?.lockedUntil) return { locked: false, retryAfterSeconds: 0 };
    const lockedUntilMs = row.lockedUntil.getTime();
    if (lockedUntilMs > now) {
      return { locked: true, retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - now) / 1000)) };
    }
    await db
      .update(loginAttempts)
      .set({ failures: 0, lockedUntil: null, updatedAt: new Date(now) })
      .where(eq(loginAttempts.email, email));
    return { locked: false, retryAfterSeconds: 0 };
  } catch {
    return { locked: false, retryAfterSeconds: 0 };
  }
}

/** Record one failed sign-in; locks at the threshold. Returns the new lock state. */
export async function recordLoginFailure(
  email: string,
  now: number = Date.now(),
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  try {
    await pruneStaleAttempts(now).catch(() => {});
    const [row] = await db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.email, email))
      .limit(1);
    const alreadyLocked = row?.lockedUntil != null && row.lockedUntil.getTime() > now;
    const failures = alreadyLocked ? (row?.failures ?? 0) : (row?.failures ?? 0) + 1;
    const lockedUntil = alreadyLocked
      ? row!.lockedUntil
      : failures >= LOGIN_MAX_FAILURES
        ? new Date(now + LOGIN_LOCK_MS)
        : null;
    if (row) {
      await db
        .update(loginAttempts)
        .set({ failures, lockedUntil, updatedAt: new Date(now) })
        .where(eq(loginAttempts.email, email));
    } else {
      await db.insert(loginAttempts).values({ email, failures, lockedUntil, updatedAt: new Date(now) });
    }
    return lockedUntil != null && lockedUntil.getTime() > now
      ? { locked: true, retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil.getTime() - now) / 1000)) }
      : { locked: false, retryAfterSeconds: 0 };
  } catch {
    return { locked: false, retryAfterSeconds: 0 };
  }
}

/** Successful sign-in clears the counter and any lock. */
export async function clearLoginFailures(email: string): Promise<void> {
  try {
    await db.delete(loginAttempts).where(eq(loginAttempts.email, email));
  } catch {
    // Best effort: a stale counter only risks an earlier lock next time.
  }
}
