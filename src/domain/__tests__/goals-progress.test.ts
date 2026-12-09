import { describe, expect, it } from "vitest";
import { goalProgressPercent, goalProgressText, nextUncompletedMilestone, type Goal, type GoalMilestone } from "../goals";

function milestone(overrides: Partial<GoalMilestone>): GoalMilestone {
  return {
    id: "m1",
    goalId: "g1",
    title: "Milestone",
    dueDate: null,
    completedAt: null,
    position: 0,
    ...overrides,
  };
}

function goal(overrides: Partial<Goal>): Goal {
  return {
    id: "g1",
    userId: "u1",
    title: "Goal",
    description: null,
    targetValue: null,
    currentValue: 0,
    unit: null,
    status: "active",
    startDate: null,
    targetDate: null,
    completedAt: null,
    reviewNote: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    milestones: [],
    links: [],
    progressHistory: [],
    ...overrides,
  };
}

describe("goalProgressPercent", () => {
  it("uses the manually recorded current/target ratio when a target exists", () => {
    expect(goalProgressPercent(goal({ targetValue: 200, currentValue: 50 }))).toBe(25);
    expect(goalProgressText(goal({ targetValue: 200, currentValue: 50, unit: "pages" }))).toBe("50/200 pages");
  });

  it("caps the percent at 100", () => {
    expect(goalProgressPercent(goal({ targetValue: 100, currentValue: 250 }))).toBe(100);
  });

  it("falls back to the completed-milestone fraction without a target", () => {
    const value = goalProgressPercent(goal({
      milestones: [
        milestone({ id: "a", completedAt: "2026-02-01T00:00:00.000Z" }),
        milestone({ id: "b" }),
        milestone({ id: "c" }),
        milestone({ id: "d" }),
      ],
    }));
    expect(value).toBe(25);
    expect(goalProgressText(goal({ currentValue: 3, unit: "books" }))).toBe("3 books");
  });

  it("returns null instead of fabricating a percent when nothing measurable exists", () => {
    expect(goalProgressPercent(goal({}))).toBeNull();
    expect(goalProgressPercent(goal({ targetValue: 0, currentValue: 5 }))).toBeNull();
  });
});

describe("nextUncompletedMilestone", () => {
  it("returns the first incomplete milestone or null", () => {
    const done = milestone({ id: "a", completedAt: "2026-02-01T00:00:00.000Z" });
    const next = milestone({ id: "b", title: "Ship it" });
    expect(nextUncompletedMilestone(goal({ milestones: [done, next] }))?.id).toBe("b");
    expect(nextUncompletedMilestone(goal({ milestones: [done] }))).toBeNull();
    expect(nextUncompletedMilestone(goal({}))).toBeNull();
  });
});
