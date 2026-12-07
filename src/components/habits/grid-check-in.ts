import type { HabitLog, HabitStatus } from "@/domain/types";
import { dateSchema } from "@/domain/validation";

export const CHECK_IN_STATUS_LABEL: Record<HabitStatus, string> = { 1: "Done", 0.5: "Partial", 0: "Missed" };

/** A scheduled day is done only when all of its check-ins are done. */
export function gridDayStatus(occurrences: number[], logs: HabitLog[]): HabitStatus | undefined {
  const byOccurrence = new Map(logs.map((log) => [log.occurrence ?? 1, log.status]));
  const statuses = occurrences.length
    ? occurrences.map((occurrence) => byOccurrence.get(occurrence))
    : [...byOccurrence.values()];
  if (statuses.length && statuses.every((status) => status === 1)) return 1;
  if (statuses.some((status) => status === 1 || status === 0.5)) return 0.5;
  if (statuses.includes(0)) return 0;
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
