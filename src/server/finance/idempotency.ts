import { createHash } from "node:crypto";

/**
 * Idempotency enforcement for money-moving creates.
 *
 * Grace period: transaction creates without an `Idempotency-Key` are accepted
 * (and counted) so old app builds keep working during rollout. After the
 * cutoff the key is required. The cutoff is evaluated in the configured
 * application timezone (env `APP_TIMEZONE`, default `Africa/Kampala`) so
 * "6 January 2027" means the start of that day locally, not in UTC.
 *
 * Env (server-only):
 * - `FINANCE_IDEMPOTENCY_REQUIRED_FROM` — YYYY-MM-DD cutoff date (default 2027-01-06)
 * - `APP_TIMEZONE` — IANA timezone (default Africa/Kampala)
 */
export const DEFAULT_IDEMPOTENCY_REQUIRED_FROM = "2027-01-06";
const DEFAULT_TIMEZONE = "Africa/Kampala";

export function appTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim();
  if (!tz) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function idempotencyRequiredFrom(): string {
  const raw = process.env.FINANCE_IDEMPOTENCY_REQUIRED_FROM?.trim();
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return DEFAULT_IDEMPOTENCY_REQUIRED_FROM;
}

/** Local date (YYYY-MM-DD) of `now` in the application timezone. */
export function appLocalDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: appTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** True once the local date reaches the configured cutoff date. */
export function idempotencyRequired(now: Date = new Date()): boolean {
  return appLocalDate(now) >= idempotencyRequiredFrom();
}

export function idempotencyRequiredMessage(): string {
  return "This app version can no longer record transactions. Please reload ETHOS to update, then try again.";
}

// --- Grace-period counter (per instance, like other in-memory limiters) ---

let missingKeyCount = 0;
let sinceResetCount = 0;

export function noteMissingIdempotencyKey(): void {
  missingKeyCount += 1;
  sinceResetCount += 1;
  if (sinceResetCount >= 100) {
    sinceResetCount = 0;
    console.info(`[idempotency] 100 finance transaction creates without Idempotency-Key (grace period, total ${missingKeyCount})`);
  }
}

export function missingIdempotencyKeyCount(): number {
  return missingKeyCount;
}

/** SHA-256 hex digest for file-hash based import deduplication. */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}
