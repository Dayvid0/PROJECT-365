import type { HabitLog, HabitStatus } from "@/domain/types";
import { habitDayStatus } from "@/domain/schedule";
import { dateSchema } from "@/domain/validation";

export const CHECK_IN_STATUS_LABEL: Record<HabitStatus, string> = { 1: "Done", 0.5: "Partial", 0: "Missed" };

/** A scheduled day is done only when all of its check-ins are done. */
export function gridDayStatus(occurrences: number[], logs: HabitLog[]): HabitStatus | undefined {
  return habitDayStatus(occurrences, logs);
}

const DAY_ANCHOR = "grid-day-";

export function gridDayAnchor(date: string) {
  return `${DAY_ANCHOR}${date}`;
}

export function gridDateFromHash(hash: string) {
  const prefix = `#${DAY_ANCHOR}`;
  if (!hash.startsWith(prefix)) return undefined;
  return dateSchema.safeParse(hash.slice(prefix.length)).data;
}
