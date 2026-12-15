import { describe, expect, it } from "vitest";
import {
  groupManageHabits,
  parseHabitManageSort,
  parseHabitManageView,
  sortManageHabits,
  summarizeManageHabits,
  filterManageHabits,
} from "./habit-manage";
import type { Habit, HabitCategory } from "./types";

function habit(
  id: string,
  name: string,
  category: HabitCategory,
  order: number,
  overrides: Partial<Habit> = {}
): Habit {
  return {
    id,
    name,
    description: null,
    category,
    order,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    color: "#22C55E",
    kind: "check_in",
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
    ...overrides,
  };
}

const habits: Habit[] = [
  habit("h1", "Sober", "health", 2),
  habit("h2", "Sleep at 11pm", "health", 1),
  habit("h3", "Meditate", "mindset", 3),
  habit("h4", "Read", "learning", 4),
  habit("h5", "Old habit", "routine", 5, { isActive: false }),
  habit("h6", "Misc thing", "other", 6),
];

describe("summarizeManageHabits", () => {
  it("counts active habits, streaks >= 1, and per-category totals from data", () => {
    const streaks = new Map([
      ["h1", 20],
      ["h3", 0],
      ["h5", 9],
    ]);
    const summary = summarizeManageHabits(habits, streaks);
    expect(summary.activeCount).toBe(5);
    expect(summary.onStreakCount).toBe(1);
    expect(summary.perCategory).toEqual({ health: 2, mindset: 1, learning: 1, other: 1 });
  });
});

describe("filterManageHabits", () => {
  it("matches name case-insensitively and combines with category", () => {
    expect(filterManageHabits(habits, { query: "SLEEP", category: "all" }).map((h) => h.id)).toEqual(["h2"]);
    expect(filterManageHabits(habits, { query: "", category: "health" }).map((h) => h.id)).toEqual(["h1", "h2"]);
    expect(filterManageHabits(habits, { query: "sober", category: "mindset" })).toEqual([]);
  });
});

describe("sortManageHabits", () => {
  const streaks = new Map([
    ["h1", 2],
    ["h2", 9],
  ]);

  it("manual uses stored order", () => {
    expect(sortManageHabits(habits, "manual", streaks).map((h) => h.id)).toEqual([
      "h2",
      "h1",
      "h3",
      "h4",
      "h5",
      "h6",
    ]);
  });

  it("az sorts by name", () => {
    expect(sortManageHabits(habits, "az", streaks).map((h) => h.id)).toEqual([
      "h3",
      "h6",
      "h5",
      "h4",
      "h2",
      "h1",
    ]);
  });

  it("streak sorts longest first", () => {
    expect(sortManageHabits(habits, "streak", streaks).map((h) => h.id)).toEqual([
      "h2",
      "h1",
      "h3",
      "h6",
      "h5",
      "h4",
    ]);
  });

  it("recent sorts by createdAt descending", () => {
    const dated = [
      habit("a", "A", "health", 1, { createdAt: "2026-01-01T00:00:00.000Z" }),
      habit("b", "B", "health", 2, { createdAt: "2026-06-01T00:00:00.000Z" }),
    ];
    expect(sortManageHabits(dated, "recent", new Map()).map((h) => h.id)).toEqual(["b", "a"]);
  });
});

describe("groupManageHabits", () => {
  it("groups in category order and hides empty sections", () => {
    const active = habits.filter((h) => h.isActive);
    const sections = groupManageHabits(active, { sort: "manual", streaks: new Map() });
    expect(sections.map((s) => s.category)).toEqual(["health", "mindset", "learning", "other"]);
    expect(sections[0]?.habits.map((h) => h.id)).toEqual(["h2", "h1"]);
  });
});

describe("persisted preference parsing", () => {
  it("falls back to defaults for unknown values", () => {
    expect(parseHabitManageSort("az")).toBe("az");
    expect(parseHabitManageSort("bogus")).toBe("manual");
    expect(parseHabitManageSort(null)).toBe("manual");
    expect(parseHabitManageView("list")).toBe("list");
    expect(parseHabitManageView("bogus")).toBe("cards");
  });
});
