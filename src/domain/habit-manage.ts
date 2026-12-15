import type { Habit, HabitCategory } from "./types";

/**
 * Pure derivations for the Manage habits page: category grouping, search /
 * category filtering, section sorting, and header counts. Streaks are computed
 * by the caller (they need logs + schedules) and passed in as a map.
 */
export type HabitManageSort = "manual" | "az" | "streak" | "recent";
export type HabitManageView = "cards" | "list";

export const HABIT_MANAGE_CATEGORY_ORDER: HabitCategory[] = [
  "health",
  "mindset",
  "learning",
  "routine",
  "work",
  "other",
];

export const HABIT_MANAGE_CATEGORY_LABELS: Record<HabitCategory, string> = {
  health: "Health",
  mindset: "Mindset",
  learning: "Learning",
  routine: "Routine",
  work: "Work",
  other: "Other",
};

export interface HabitManageSection {
  category: HabitCategory;
  habits: Habit[];
}

export interface HabitManageSummary {
  activeCount: number;
  onStreakCount: number;
  perCategory: Partial<Record<HabitCategory, number>>;
}

export function summarizeManageHabits(
  habits: readonly Habit[],
  streaks: ReadonlyMap<string, number>
): HabitManageSummary {
  const perCategory: Partial<Record<HabitCategory, number>> = {};
  let activeCount = 0;
  let onStreakCount = 0;
  for (const habit of habits) {
    if (!habit.isActive) continue;
    activeCount += 1;
    perCategory[habit.category] = (perCategory[habit.category] ?? 0) + 1;
    if ((streaks.get(habit.id) ?? 0) >= 1) onStreakCount += 1;
  }
  return { activeCount, onStreakCount, perCategory };
}

export function filterManageHabits(
  habits: readonly Habit[],
  options: { query: string; category: HabitCategory | "all" }
): Habit[] {
  const needle = options.query.trim().toLowerCase();
  return habits.filter((habit) => {
    if (options.category !== "all" && habit.category !== options.category) return false;
    return !needle || habit.name.toLowerCase().includes(needle);
  });
}

export function sortManageHabits(
  habits: readonly Habit[],
  sort: HabitManageSort,
  streaks: ReadonlyMap<string, number>
): Habit[] {
  const sorted = [...habits];
  switch (sort) {
    case "az":
      sorted.sort((a, b) => a.name.localeCompare(b.name) || a.order - b.order);
      break;
    case "streak":
      sorted.sort(
        (a, b) =>
          (streaks.get(b.id) ?? 0) - (streaks.get(a.id) ?? 0) ||
          a.name.localeCompare(b.name) ||
          a.order - b.order
      );
      break;
    case "recent":
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.order - a.order);
      break;
    case "manual":
    default:
      sorted.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
      break;
  }
  return sorted;
}

/** Groups (already filtered) habits into category sections in display order, hiding empty ones. */
export function groupManageHabits(
  habits: readonly Habit[],
  options: { sort: HabitManageSort; streaks: ReadonlyMap<string, number> }
): HabitManageSection[] {
  const byCategory = new Map<HabitCategory, Habit[]>();
  for (const habit of habits) {
    const list = byCategory.get(habit.category) ?? [];
    list.push(habit);
    byCategory.set(habit.category, list);
  }
  return HABIT_MANAGE_CATEGORY_ORDER.filter((category) => byCategory.has(category)).map(
    (category) => ({
      category,
      habits: sortManageHabits(byCategory.get(category) ?? [], options.sort, options.streaks),
    })
  );
}

const SORTS: readonly HabitManageSort[] = ["manual", "az", "streak", "recent"];

export function parseHabitManageSort(value: unknown): HabitManageSort {
  return SORTS.includes(value as HabitManageSort) ? (value as HabitManageSort) : "manual";
}

export function parseHabitManageView(value: unknown): HabitManageView {
  return value === "list" ? "list" : "cards";
}
