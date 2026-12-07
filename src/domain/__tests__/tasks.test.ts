import { describe, expect, it } from "vitest";
import {
  applyTaskAction,
  classifyTaskBucket,
  generateTaskOccurrenceDates,
  isTaskOverdue,
  normaliseTaskTags,
  subtaskParentError,
  subtaskProgress,
  taskDueOnForOccurrence,
} from "../tasks";
import {
  createCalendarEventSchema,
  createTaskRecurrenceRuleSchema,
  createTaskSchema,
  updateTaskSchema,
} from "../validation";

describe("task lifecycle", () => {
  const base = {
    status: "pending" as const,
    completedAt: null,
    cancelledAt: null,
    archivedAt: null,
  };

  it("starts a pending task", () => {
    expect(applyTaskAction(base, "start", "2026-12-07T10:00:00.000Z")).toEqual({
      ...base,
      status: "in_progress",
    });
  });

  it("completes a pending task directly", () => {
    expect(applyTaskAction(base, "complete", "2026-12-07T10:00:00.000Z")).toEqual({
      ...base,
      status: "completed",
      completedAt: "2026-12-07T10:00:00.000Z",
    });
  });

  it("completes an in-progress task", () => {
    const started = { ...base, status: "in_progress" as const };
    expect(applyTaskAction(started, "complete", "2026-12-07T10:00:00.000Z").status).toBe(
      "completed"
    );
  });

  it("rejects completing a cancelled task without restoring it first", () => {
    const cancelled = {
      ...base,
      status: "cancelled" as const,
      cancelledAt: "2026-12-06T10:00:00.000Z",
    };
    expect(() => applyTaskAction(cancelled, "complete", "2026-12-07T10:00:00.000Z")).toThrow(
      /without restoring/i
    );
  });

  it("reopens a completed task and clears timestamps", () => {
    const completed = {
      ...base,
      status: "completed" as const,
      completedAt: "2026-12-06T10:00:00.000Z",
    };
    expect(applyTaskAction(completed, "reopen", "2026-12-07T10:00:00.000Z")).toEqual({
      ...base,
      status: "pending",
      completedAt: null,
      cancelledAt: null,
    });
  });

  it("cancels pending and in-progress tasks and clears completedAt", () => {
    const inProgress = {
      ...base,
      status: "in_progress" as const,
      completedAt: null,
    };
    expect(applyTaskAction(inProgress, "cancel", "2026-12-07T10:00:00.000Z")).toEqual({
      ...base,
      status: "cancelled",
      cancelledAt: "2026-12-07T10:00:00.000Z",
      completedAt: null,
    });
  });

  it("restores a cancelled task to pending", () => {
    const cancelled = {
      ...base,
      status: "cancelled" as const,
      cancelledAt: "2026-12-06T10:00:00.000Z",
    };
    expect(applyTaskAction(cancelled, "restore", "2026-12-07T10:00:00.000Z")).toEqual({
      ...base,
      status: "pending",
      cancelledAt: null,
      completedAt: null,
    });
  });

  it("archives without changing status and unarchives", () => {
    const completed = {
      ...base,
      status: "completed" as const,
      completedAt: "2026-12-06T10:00:00.000Z",
    };
    const archived = applyTaskAction(completed, "archive", "2026-12-07T10:00:00.000Z");
    expect(archived.status).toBe("completed");
    expect(archived.completedAt).toBe("2026-12-06T10:00:00.000Z");
    expect(archived.archivedAt).toBe("2026-12-07T10:00:00.000Z");

    expect(applyTaskAction(archived, "unarchive", "2026-12-08T10:00:00.000Z").archivedAt).toBeNull();
  });

  it("rejects invalid transitions", () => {
    expect(() => applyTaskAction(base, "reopen", "2026-12-07T10:00:00.000Z")).toThrow();
    expect(() =>
      applyTaskAction({ ...base, status: "completed", completedAt: "2026-12-01T00:00:00.000Z" }, "start", "2026-12-07T10:00:00.000Z")
    ).toThrow();
    expect(() =>
      applyTaskAction({ ...base, status: "completed", completedAt: "2026-12-01T00:00:00.000Z" }, "cancel", "2026-12-07T10:00:00.000Z")
    ).toThrow();
  });
});

describe("subtask progress", () => {
  it("counts only applicable children and excludes archived/cancelled", () => {
    expect(
      subtaskProgress([
        { status: "completed", archivedAt: null },
        { status: "pending", archivedAt: null },
        { status: "cancelled", archivedAt: null },
        { status: "completed", archivedAt: "2026-12-01T00:00:00.000Z" },
      ])
    ).toEqual({ total: 2, completed: 1 });
  });

  it("enforces one-level subtask depth", () => {
    expect(subtaskParentError({ parentId: "p1", childId: "p1", parentIsSubtask: false })).toMatch(/own parent/);
    expect(subtaskParentError({ parentId: "p1", childId: "c1", parentIsSubtask: true })).toMatch(/one level/);
    expect(subtaskParentError({ parentId: "p1", childId: "c1", parentIsSubtask: false })).toBeNull();
  });
});

describe("task buckets", () => {
  it("classifies overdue, today, upcoming, unscheduled and completed", () => {
    const today = "2026-12-07";
    expect(classifyTaskBucket({ status: "pending", dueOn: "2026-12-06", scheduledOn: null, archivedAt: null }, today)).toBe("overdue");
    expect(classifyTaskBucket({ status: "pending", dueOn: null, scheduledOn: "2026-12-07", archivedAt: null }, today)).toBe("today");
    expect(classifyTaskBucket({ status: "pending", dueOn: "2026-12-10", scheduledOn: null, archivedAt: null }, today)).toBe("upcoming");
    expect(classifyTaskBucket({ status: "pending", dueOn: null, scheduledOn: null, archivedAt: null }, today)).toBe("unscheduled");
    expect(classifyTaskBucket({ status: "completed", dueOn: "2026-12-06", scheduledOn: null, archivedAt: null }, today)).toBe("completed");
    expect(classifyTaskBucket({ status: "cancelled", dueOn: "2026-12-06", scheduledOn: null, archivedAt: null }, today)).toBe("completed");
  });

  it("treats due date as overdue-relevant when scheduled is absent", () => {
    expect(isTaskOverdue({ status: "pending", dueOn: "2026-12-06", scheduledOn: null, archivedAt: null }, "2026-12-07")).toBe(true);
    expect(isTaskOverdue({ status: "completed", dueOn: "2026-12-06", scheduledOn: null, archivedAt: null }, "2026-12-07")).toBe(false);
  });
});

describe("tag normalisation", () => {
  it("trims, lowercases, dedupes and caps tags", () => {
    expect(normaliseTaskTags([" Work ", "work", "PERSONAL", "", "  "])).toEqual(["work", "personal"]);
    const many = Array.from({ length: 20 }, (_, i) => `tag-${i}`);
    expect(normaliseTaskTags(many)).toHaveLength(12);
  });
});

describe("recurrence generation", () => {
  it("generates daily occurrences with interval across month boundaries", () => {
    expect(
      generateTaskOccurrenceDates(
        { frequency: "daily", interval: 2, weekdays: [], dayOfMonth: null, startsOn: "2026-02-27", endsOn: "2026-03-05", maxOccurrences: null },
        "2026-03-05"
      )
    ).toEqual(["2026-02-27", "2026-03-01", "2026-03-03", "2026-03-05"]);
  });

  it("generates weekly occurrences for explicit weekdays and respects interval weeks", () => {
    // 2026-12-07 is a Monday. Every 2 weeks on Mon/Wed.
    expect(
      generateTaskOccurrenceDates(
        { frequency: "weekly", interval: 2, weekdays: [1, 3], dayOfMonth: null, startsOn: "2026-12-07", endsOn: "2026-12-31", maxOccurrences: null },
        "2026-12-31"
      )
    ).toEqual(["2026-12-07", "2026-12-09", "2026-12-21", "2026-12-23"]);
  });

  it("does not generate weekly occurrences when weekdays are empty (invalid rule defense)", () => {
    expect(
      generateTaskOccurrenceDates(
        { frequency: "weekly", interval: 1, weekdays: [], dayOfMonth: null, startsOn: "2026-12-07", endsOn: "2026-12-21", maxOccurrences: null },
        "2026-12-21"
      )
    ).toEqual([]);
  });

  it("clamps monthly occurrences to the last day of shorter months", () => {
    expect(
      generateTaskOccurrenceDates(
        { frequency: "monthly", interval: 1, weekdays: [], dayOfMonth: 31, startsOn: "2026-01-31", endsOn: "2026-04-30", maxOccurrences: null },
        "2026-04-30"
      )
    ).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("respects endsOn and maxOccurrences bounds", () => {
    expect(
      generateTaskOccurrenceDates(
        { frequency: "daily", interval: 1, weekdays: [], dayOfMonth: null, startsOn: "2026-12-01", endsOn: "2026-12-10", maxOccurrences: 3 },
        "2026-12-31"
      )
    ).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);

    expect(
      generateTaskOccurrenceDates(
        { frequency: "daily", interval: 1, weekdays: [], dayOfMonth: null, startsOn: "2026-12-01", endsOn: "2026-12-03", maxOccurrences: null },
        "2026-12-31"
      )
    ).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });

  it("uses calendar dates (DST-stable) and applies due offsets", () => {
    // US DST spring-forward 2026-03-08; date math must remain calendar-based.
    expect(
      generateTaskOccurrenceDates(
        { frequency: "daily", interval: 1, weekdays: [], dayOfMonth: null, startsOn: "2026-03-07", endsOn: "2026-03-09", maxOccurrences: null },
        "2026-03-09"
      )
    ).toEqual(["2026-03-07", "2026-03-08", "2026-03-09"]);

    expect(taskDueOnForOccurrence("2026-03-08", 2)).toBe("2026-03-10");
    expect(taskDueOnForOccurrence("2026-03-08", null)).toBeNull();
  });
});

describe("task validation", () => {
  it("accepts a minimal task create and rejects invalid schedule", () => {
    expect(createTaskSchema.safeParse({ title: "Buy milk" }).success).toBe(true);
    expect(
      createTaskSchema.safeParse({ title: "x", startMinute: 600, endMinute: 600 }).success
    ).toBe(false);
  });

  it("requires a change for updates and rejects unknown fields", () => {
    expect(updateTaskSchema.safeParse({}).success).toBe(false);
    expect(updateTaskSchema.safeParse({ title: "Renamed" }).success).toBe(true);
    expect(updateTaskSchema.safeParse({ title: "Renamed", userId: "nope" }).success).toBe(false);
  });

  it("validates recurrence rules and event bounds", () => {
    expect(
      createTaskRecurrenceRuleSchema.safeParse({
        title: "Weekly review",
        frequency: "weekly",
        weekdays: [1],
        startsOn: "2026-12-07",
      }).success
    ).toBe(true);

    expect(
      createCalendarEventSchema.safeParse({
        title: "Meeting",
        startDate: "2026-12-07",
        endDate: "2026-12-08",
        isAllDay: false,
        startMinute: 540,
        endMinute: 600,
      }).success
    ).toBe(false); // multi-day timed event deferred

    expect(
      createCalendarEventSchema.safeParse({
        title: "All day",
        startDate: "2026-12-07",
        endDate: "2026-12-07",
        isAllDay: true,
        startMinute: 540,
      }).success
    ).toBe(false);
  });
});


describe("recurrence rule validation (F1)", () => {
  it("rejects weekly recurrence with empty weekdays", () => {
    const result = createTaskRecurrenceRuleSchema.safeParse({
      title: "Weekly",
      frequency: "weekly",
      interval: 1,
      weekdays: [],
      startsOn: "2026-12-07",
      timezone: "UTC",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes("weekday"))).toBe(true);
    }
  });

  it("accepts weekly recurrence with at least one weekday", () => {
    const result = createTaskRecurrenceRuleSchema.safeParse({
      title: "Weekly",
      frequency: "weekly",
      interval: 1,
      weekdays: [1, 3],
      startsOn: "2026-12-07",
      timezone: "UTC",
    });
    expect(result.success).toBe(true);
  });
});
