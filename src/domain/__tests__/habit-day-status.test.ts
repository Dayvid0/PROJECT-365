import { describe, expect, it } from "vitest";
import { habitDayStatus } from "../schedule";
import type { HabitLog } from "../types";

function log(occurrence: number, status: HabitLog["status"]): HabitLog {
  return { habitId: "h1", date: "2026-12-08", occurrence, status, updatedAt: "2026-12-08T10:00:00.000Z" };
}

describe("habitDayStatus", () => {
  it("is done only when every occurrence is done", () => {
    expect(habitDayStatus([1, 2], [log(1, 1), log(2, 1)])).toBe(1);
    expect(habitDayStatus([1], [log(1, 1)])).toBe(1);
  });

  it("is partial when any work is saved but not everything is done", () => {
    expect(habitDayStatus([1, 2], [log(1, 1)])).toBe(0.5);
    expect(habitDayStatus([1], [log(1, 0.5)])).toBe(0.5);
    expect(habitDayStatus([1, 2], [log(1, 0.5), log(2, 0)])).toBe(0.5);
  });

  it("is missed only on an explicit miss log", () => {
    expect(habitDayStatus([1], [log(1, 0)])).toBe(0);
  });

  it("is undefined when nothing has been recorded", () => {
    expect(habitDayStatus([1, 2], [])).toBeUndefined();
    expect(habitDayStatus([], [])).toBeUndefined();
  });
});
