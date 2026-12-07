import { describe, expect, it } from "vitest";
import { projectPlannerItems } from "../planner";

describe("planner projection", () => {
  it("projects tasks, events and habit occurrences with stable keys and overlap detection", () => {
    const projection = projectPlannerItems({
      from: "2026-12-07",
      to: "2026-12-07",
      timezone: "UTC",
      tasks: [{
        id: "t1", userId: "u1", parentTaskId: null, title: "Task A", notes: null,
        status: "pending", priority: "medium", energy: "medium", dueOn: null,
        scheduledOn: "2026-12-07", startMinute: 540, endMinute: 600, timezone: "UTC",
        recurrenceRuleId: null, occurrenceOn: null, tags: [], position: 0,
        completedAt: null, cancelledAt: null, archivedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
      }, {
        id: "t2", userId: "u1", parentTaskId: null, title: "Task B", notes: null,
        status: "pending", priority: "medium", energy: "medium", dueOn: null,
        scheduledOn: "2026-12-07", startMinute: 570, endMinute: 630, timezone: "UTC",
        recurrenceRuleId: null, occurrenceOn: null, tags: [], position: 0,
        completedAt: null, cancelledAt: null, archivedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
      }],
      events: [{
        id: "e1", userId: "u1", title: "Event", description: null, location: null,
        startDate: "2026-12-07", endDate: "2026-12-07", startMinute: null, endMinute: null,
        isAllDay: true, timezone: "UTC", color: null, archivedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
      }],
      habits: [{ id: "h1", name: "Read", description: null, category: "learning", order: 0, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", color: "#000", kind: "check_in", targetValue: null, unit: null, targetDurationSeconds: null }],
      schedules: [{
        id: "s1", habitId: "h1", version: 1, effectiveFrom: "2026-01-01", effectiveTo: null,
        cadence: "daily", weekdays: [], timesPerWeek: null, intervalDays: null, monthDay: null,
        timesPerDay: 1, targetValue: null, unit: null, targetDurationSeconds: null,
        dayStartMinute: 0, timezone: "UTC", anchorDate: "2026-01-01", createdAt: "2026-01-01T00:00:00.000Z",
      }],
      exceptions: [],
      logs: [],
      includeHabits: true,
    });

    expect(projection.items.map((i) => i.key)).toContain("task:t1");
    expect(projection.items.map((i) => i.key)).toContain("event:e1");
    expect(projection.items.map((i) => i.key)).toContain("habit:h1:2026-12-07:1");
    expect(projection.counts).toEqual({ tasks: 2, events: 1, habitProjections: 1 });
    expect(projection.overlaps).toEqual([{ date: "2026-12-07", leftKey: "task:t1", rightKey: "task:t2" }]);
  });
});
