import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appLocalDate,
  idempotencyRequired,
  idempotencyRequiredFrom,
  missingIdempotencyKeyCount,
  noteMissingIdempotencyKey,
  sha256Hex,
} from "./idempotency";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("idempotency cutoff (application timezone)", () => {
  it("defaults to 2027-01-06 in Africa/Kampala when unset", () => {
    vi.stubEnv("APP_TIMEZONE", "");
    vi.stubEnv("FINANCE_IDEMPOTENCY_REQUIRED_FROM", "");
    expect(idempotencyRequiredFrom()).toBe("2027-01-06");
    // 2027-01-05T21:30Z is already 2027-01-06 00:30 in Kampala (UTC+3).
    expect(appLocalDate(new Date("2027-01-05T21:30:00.000Z"))).toBe("2027-01-06");
    expect(idempotencyRequired(new Date("2027-01-05T21:30:00.000Z"))).toBe(true);
    // 2027-01-05T20:59Z is still 2027-01-05 23:59 in Kampala.
    expect(idempotencyRequired(new Date("2027-01-05T20:59:00.000Z"))).toBe(false);
  });

  it("honours a custom cutoff date and timezone", () => {
    vi.stubEnv("APP_TIMEZONE", "UTC");
    vi.stubEnv("FINANCE_IDEMPOTENCY_REQUIRED_FROM", "2027-03-01");
    expect(idempotencyRequiredFrom()).toBe("2027-03-01");
    expect(idempotencyRequired(new Date("2027-02-28T23:59:00.000Z"))).toBe(false);
    expect(idempotencyRequired(new Date("2027-03-01T00:00:00.000Z"))).toBe(true);
  });

  it("ignores malformed cutoff values", () => {
    vi.stubEnv("FINANCE_IDEMPOTENCY_REQUIRED_FROM", "next-tuesday");
    expect(idempotencyRequiredFrom()).toBe("2027-01-06");
  });
});

describe("missing-key counter", () => {
  it("increments per keyless create", () => {
    const before = missingIdempotencyKeyCount();
    noteMissingIdempotencyKey();
    noteMissingIdempotencyKey();
    expect(missingIdempotencyKeyCount()).toBe(before + 2);
  });
});

describe("sha256Hex", () => {
  it("hashes bytes and strings identically", () => {
    expect(sha256Hex("abc")).toBe(sha256Hex(new TextEncoder().encode("abc")));
    expect(sha256Hex("abc")).toMatch(/^[a-f0-9]{64}$/);
  });
});
