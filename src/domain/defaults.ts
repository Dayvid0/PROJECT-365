import type { Habit, HabitCategory } from "./types";
import { CATEGORY_COLORS } from "@/lib/constants";

export interface DefaultHabitSeed {
  name: string;
  category: HabitCategory;
  color: string;
}

/** Neutral starter habits for new users. Nothing here is tied to one person's routine. */
export const DEFAULT_HABIT_SEEDS: readonly DefaultHabitSeed[] = [
  { name: "Move your body", category: "health", color: CATEGORY_COLORS.health },
  { name: "Drink water", category: "health", color: CATEGORY_COLORS.health },
  { name: "Eat a nourishing meal", category: "health", color: CATEGORY_COLORS.health },
  { name: "Get fresh air", category: "health", color: CATEGORY_COLORS.health },
  { name: "Read a few pages", category: "learning", color: CATEGORY_COLORS.learning },
  { name: "Learn one new thing", category: "learning", color: CATEGORY_COLORS.learning },
  { name: "Take a quiet moment", category: "mindset", color: CATEGORY_COLORS.mindset },
  { name: "Write a short reflection", category: "mindset", color: CATEGORY_COLORS.mindset },
  { name: "Focus on one important task", category: "work", color: CATEGORY_COLORS.work },
  { name: "Tidy one small area", category: "routine", color: CATEGORY_COLORS.routine },
  { name: "Plan the day", category: "routine", color: CATEGORY_COLORS.routine },
  { name: "Wind down for sleep", category: "routine", color: CATEGORY_COLORS.routine },
];

export function buildDefaultHabits(
  makeId: () => string = () => crypto.randomUUID(),
  now: Date = new Date()
): Habit[] {
  return DEFAULT_HABIT_SEEDS.map((seed, index) => ({
    id: makeId(),
    name: seed.name,
    description: null,
    category: seed.category,
    color: seed.color || CATEGORY_COLORS[seed.category],
    order: index,
    isActive: true,
    createdAt: now.toISOString(),
    kind: "check_in",
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
  }));
}
