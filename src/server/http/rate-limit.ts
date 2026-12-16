/**
 * Minimal fixed-window rate limiting for public write surfaces (telemetry
 * beacons, consent, invite lookups). Same operational caveat as the auth
 * rate limiter in `src/server/auth.ts`: storage is per-instance memory on
 * serverless — it blunts naive flooding and token guessing from one source
 * but is not a distributed limiter. Client IP comes from the trusted
 * platform headers (`x-forwarded-for` first hop, then `x-real-ip`), matching
 * the auth configuration; behind a proxy that does not strip these headers
 * the first hop could be spoofed, which only weakens (never strengthens)
 * the limit for that caller.
 */

export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return headers.get("x-real-ip")?.trim() || "unknown";
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly pruneAbove = 10_000
  ) {}

  /** Number of live buckets (test/observability aid). */
  get size(): number {
    return this.buckets.size;
  }

  tryAcquire(key: string, now: number = Date.now()): boolean {
    if (this.buckets.size > this.pruneAbove) this.prune(now);
    const bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (bucket.count >= this.limit) return false;
    bucket.count += 1;
    return true;
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) this.buckets.delete(key);
    }
  }
}

const MINUTE = 60_000;

/** Conservative per-IP/per-visitor budgets for the telemetry write routes. */
export const telemetryEventIpLimiter = new FixedWindowRateLimiter(120, MINUTE);
export const telemetryEventVisitorLimiter = new FixedWindowRateLimiter(120, MINUTE);
export const telemetryErrorIpLimiter = new FixedWindowRateLimiter(30, MINUTE);
export const telemetryErrorVisitorLimiter = new FixedWindowRateLimiter(30, MINUTE);
export const consentIpLimiter = new FixedWindowRateLimiter(10, MINUTE);
/** Invite-token lookups: generous for link sharing, hostile to guessing. */
export const inviteLookupLimiter = new FixedWindowRateLimiter(30, MINUTE);
