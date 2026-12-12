import { describe, expect, it } from "vitest";
import { focusSecondsByDay, type FocusSession } from "../focus";

function session(overrides: Partial<FocusSession>): FocusSession {
  return {
    id: "s1",
    userId: "u1",
    status: "completed",
    kind: "focus",
    label: null,
    startedAt: "2026-12-07T09:00:00.000Z",
    endedAt: "2026-12-07T10:00:00.000Z",
    durationSeconds: 3600,
    targetMinutes: null,
    linkedEntityType: null,
    linkedEntityId: null,
    note: null,
    createdAt: "2026-12-07T09:00:00.000Z",
    updatedAt: "2026-12-07T10:00:00.000Z",
    ...overrides,
  };
}

describe("focusSecondsByDay", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");

  it("returns seven trailing-day buckets ending on endDate, zeros included", () => {
    const buckets = focusSecondsByDay([], { endDate: "2026-12-08", timezone: "UTC", now });
    expect(buckets.map((b) => b.date)).toEqual([
      "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08",
    ]);
    expect(buckets.every((b) => b.seconds === 0)).toBe(true);
  });

  it("counts completed focus work on its end date and excludes breaks and cancelled sessions", () => {
    const buckets = focusSecondsByDay([
      session({ id: "work" }),
      session({ id: "break", kind: "break", durationSeconds: 900 }),
      session({ id: "cancelled", status: "cancelled", durationSeconds: 1800 }),
    ], { endDate: "2026-12-08", timezone: "UTC", now });
    expect(buckets.find((b) => b.date === "2026-12-07")?.seconds).toBe(3600);
    expect(buckets.reduce((sum, b) => sum + b.seconds, 0)).toBe(3600);
  });

  it("counts paused persisted duration and running elapsed time without double counting", () => {
    const buckets = focusSecondsByDay([
      session({
        id: "paused", status: "paused", endedAt: null,
        startedAt: "2026-12-08T08:00:00.000Z", durationSeconds: 1800,
      }),
      session({
        id: "running", status: "running", endedAt: null,
        startedAt: "2026-12-08T11:30:00.000Z", durationSeconds: 600,
      }),
    ], { endDate: "2026-12-08", timezone: "UTC", now });
    // paused 1800 persisted + running 600 persisted + 1800 elapsed segment.
    expect(buckets.find((b) => b.date === "2026-12-08")?.seconds).toBe(4200);
  });

  it("buckets by the user's timezone, not UTC", () => {
    // 2026-12-08T02:00Z is still 2026-12-07 in Pacific/Honolulu (UTC-10).
    const buckets = focusSecondsByDay([
      session({ startedAt: "2026-12-08T01:00:00.000Z", endedAt: "2026-12-08T02:00:00.000Z" }),
    ], { endDate: "2026-12-08", timezone: "Pacific/Honolulu", now });
    expect(buckets.find((b) => b.date === "2026-12-07")?.seconds).toBe(3600);
    expect(buckets.find((b) => b.date === "2026-12-08")?.seconds).toBe(0);
  });

  it("ignores sessions outside the window", () => {
    const buckets = focusSecondsByDay([
      session({ startedAt: "2026-11-01T09:00:00.000Z", endedAt: "2026-11-01T10:00:00.000Z" }),
    ], { endDate: "2026-12-08", timezone: "UTC", now });
    expect(buckets.reduce((sum, b) => sum + b.seconds, 0)).toBe(0);
  });
});
