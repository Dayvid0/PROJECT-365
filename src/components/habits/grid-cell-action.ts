import { cycleStatus } from "@/domain/calculations";
import type { HabitStatus } from "@/domain/types";

/**
 * What tapping a grid cell should do next.
 *
 * The cell cycle is: no log → done → partial → missed → excused.
 * Tapping an excused day removes the exception and returns it to "no log",
 * which keeps the cycle walkable in both directions.
 */
export type GridCellAction =
  | { type: "cycle"; status: HabitStatus }
  | { type: "excuse" }
  | { type: "remove-exception" };

export function nextGridCellAction(input: {
  excused: boolean;
  status: HabitStatus | undefined;
}): GridCellAction {
  if (input.excused) return { type: "remove-exception" };
  if (input.status === 0) return { type: "excuse" };
  return { type: "cycle", status: cycleStatus(input.status) };
}
