import { Notebook } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatEntryDateKey } from "./journal-future";

export interface JournalSourceFields {
  source?: string | null;
  sourceWeekStart?: string | null;
  entryDate: string;
}

/** Human-readable source label for weekly-review imports; null for manual entries. */
export function weeklyReviewSourceLabel(entry: JournalSourceFields): string | null {
  if (entry.source !== "weekly_review") return null;
  const weekStart = entry.sourceWeekStart || entry.entryDate;
  return `Weekly review · week of ${formatEntryDateKey(weekStart)}`;
}

export function WeeklyReviewSourceLabel({
  entry,
  className,
}: {
  entry: JournalSourceFields;
  className?: string;
}) {
  const label = weeklyReviewSourceLabel(entry);
  if (!label) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[0.6875rem] font-medium text-[#7A5C0E] dark:text-[#F2C744]",
        className,
      )}
    >
      <Notebook className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
