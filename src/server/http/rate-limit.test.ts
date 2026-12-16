import { describe, expect, it } from "vitest";
import { clientIp, FixedWindowRateLimiter } from "./rate-limit";

describe("FixedWindowRateLimiter", () => {
  it("allows up to the limit inside a window and rejects beyond it", () => {
    const limiter = new FixedWindowRateLimiter(3, 60_000);
    const t0 = 1_000_000;
    expect(limiter.tryAcquire("a", t0)).toBe(true);
    expect(limiter.tryAcquire("a", t0 + 1)).toBe(true);
    expect(limiter.tryAcquire("a", t0 + 2)).toBe(true);
    expect(limiter.tryAcquire("a", t0 + 3)).toBe(false);
    expect(limiter.tryAcquire("a", t0 + 59_999)).toBe(false);
    expect(limiter.tryAcquire("a", t0 + 60_000)).toBe(true);
  });

  it("keeps keys independent and resets counts per window", () => {
    const limiter = new FixedWindowRateLimiter(1, 60_000);
    expect(limiter.tryAcquire("a", 0)).toBe(true);
    expect(limiter.tryAcquire("b", 0)).toBe(true);
    expect(limiter.tryAcquire("a", 1)).toBe(false);
    expect(limiter.tryAcquire("a", 60_000)).toBe(true);
  });

  it("prunes expired buckets so the map stays bounded", () => {
    const limiter = new FixedWindowRateLimiter(1, 1_000, 100);
    for (let i = 0; i < 200; i++) limiter.tryAcquire(`k${i}`, 0);
    limiter.tryAcquire("fresh", 5_000);
    expect(limiter.size).toBeLessThan(200);
  });
});

describe("clientIp", () => {
  it("prefers the first x-forwarded-for hop, then x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.3" }))).toBe("198.51.100.3");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
