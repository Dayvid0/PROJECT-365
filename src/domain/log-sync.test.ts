import { describe, expect, it } from "vitest";
import { latestAllowedLogDate } from "./schedule";
import { logKey } from "./calculations";
import { dedupeLogs } from "./calculations";
import type { HabitLog } from "./types";

describe("latestAllowedLogDate", () => {
  it("returns today in the user's timezone around midnight (Africa/Kampala, UTC+3)", () => {
    // 2026-12-15T21:30Z is already 2026-12-16 00:30 in Kampala.
    const afterMidnightLocal = new Date("2026-12-15T21:30:00.000Z");
    expect(latestAllowedLogDate("Africa/Kampala", afterMidnightLocal)).toBe("2026-12-16");
    expect(latestAllowedLogDate("UTC", afterMidnightLocal)).toBe("2026-12-15");

    // 2026-12-15T20:59Z is still 2026-12-15 23:59 in Kampala.
    const beforeMidnightLocal = new Date("2026-12-15T20:59:00.000Z");
    expect(latestAllowedLogDate("Africa/Kampala", beforeMidnightLocal)).toBe("2026-12-15");
    expect(latestAllowedLogDate("UTC", beforeMidnightLocal)).toBe("2026-12-15");
  });
});

describe("logKey with userId", () => {
  const log: HabitLog = {
    habitId: "h1", date: "2026-12-08", status: 1, updatedAt: "2026-12-08T10:00:00.000Z", occurrence: 2,
  };

  it("includes the userId when supplied so different users never collide", () => {
    expect(logKey(log, "user-a")).toBe("user-a:2026-12-08_h1_2");
    expect(logKey(log, "user-b")).toBe("user-b:2026-12-08_h1_2");
    expect(logKey(log)).toBe("2026-12-08_h1_2");
  });

  it("dedupeLogs can be scoped per user", () => {
    const a: HabitLog = { ...log, status: 1 };
    const b: HabitLog = { ...log, status: 0 };
    expect(dedupeLogs([a, b], "user-a")).toHaveLength(1);
    expect(dedupeLogs([a, b])).toHaveLength(1);
  });
});
