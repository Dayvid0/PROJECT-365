import { describe, expect, it } from "vitest";
import { HABIT_CATEGORIES } from "@/lib/constants";
import { DEFAULT_HABIT_SEEDS, buildDefaultHabits } from "../defaults";

describe("default starter habits", () => {
  it("uses unique names and supported categories", () => {
    const names = DEFAULT_HABIT_SEEDS.map((seed) => seed.name);

    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    for (const seed of DEFAULT_HABIT_SEEDS) {
      expect(HABIT_CATEGORIES).toContain(seed.category);
    }
  });

  it("builds one active check-in habit per seed", () => {
    let nextId = 0;
    const habits = buildDefaultHabits(
      () => `habit-${nextId++}`,
      new Date("2026-01-01T00:00:00.000Z"),
    );

    expect(habits).toHaveLength(DEFAULT_HABIT_SEEDS.length);
    expect(habits.map((habit) => habit.name)).toEqual(DEFAULT_HABIT_SEEDS.map((seed) => seed.name));
    expect(habits.every((habit) => habit.kind === "check_in" && habit.isActive)).toBe(true);
    expect(habits.every((habit) => habit.description === null)).toBe(true);
  });
});
