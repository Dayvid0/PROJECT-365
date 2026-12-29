"use client";

import { useMemo, useState } from "react";
import {
  formatWeeklyReviewSnapshot,
  recentWeeklyReviewWeekStarts,
  weekStartFor,
} from "@/domain/weekly-review";
import type { JournalEntry } from "@/domain/journal";
import { formatPercent } from "@/domain/calculations";
import { errorMessage } from "@/lib/api";
import { useImportWeeklyJournal } from "@/lib/hooks/use-journal";
import { useWeeklyReview, useWeeklyReviewWeeks } from "@/lib/hooks/use-weekly-review";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

function formatWeekDate(weekStart: string): string {
  const date = new Date(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return weekStart;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function deltaLabel(delta: number | null): string {
  if (delta === null) return "No prior schedule to compare";
  const rounded = Math.round(delta);
  if (rounded === 0) return "Same as last week";
  return `${rounded > 0 ? "+" : ""}${rounded} pts vs last week`;
}

export interface JournalWeeklyImportDialogProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: Pick<JournalEntry, "id" | "source" | "sourceWeekStart" | "deletedAt">[];
  onOpenEntry: (entryId: string) => void;
}

export function JournalWeeklyImportDialog({
  userId,
  open,
  onOpenChange,
  entries,
  onOpenEntry,
}: JournalWeeklyImportDialogProps) {
  const [selectedWeek, setSelectedWeek] = useState(() =>
    weekStartFor(new Date().toISOString().slice(0, 10)),
  );
  const [currentWeekStart] = useState(() =>
    weekStartFor(new Date().toISOString().slice(0, 10)),
  );
  const [importError, setImportError] = useState<string | null>(null);

  const weeksQuery = useWeeklyReviewWeeks(userId, { enabled: open });
  const storedWeeks = weeksQuery.data?.weeks;
  const weekOptions = useMemo(() => {
    const byWeek = new Map<string, boolean>();
    for (const weekStart of recentWeeklyReviewWeekStarts(currentWeekStart)) {
      byWeek.set(weekStart, false);
    }
    for (const stored of storedWeeks ?? []) {
      if (!stored.weekStart) continue;
      byWeek.set(stored.weekStart, Boolean(stored.hasNote));
    }
    return [...byWeek.entries()]
      .map(([weekStart, hasNote]) => ({ weekStart, hasNote }))
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  }, [currentWeekStart, storedWeeks]);

  const reviewQuery = useWeeklyReview(userId, open ? selectedWeek : "");
  const review = reviewQuery.data?.review ?? null;
  const snapshot = useMemo(
    () => (review ? formatWeeklyReviewSnapshot(review) : ""),
    [review],
  );
  const importWeekly = useImportWeeklyJournal(userId);

  const importedEntryId = useMemo(() => {
    const match = entries.find(
      (entry) =>
        entry.source === "weekly_review" &&
        entry.sourceWeekStart === selectedWeek &&
        !entry.deletedAt,
    );
    return match?.id ?? null;
  }, [entries, selectedWeek]);

  const previewLoading =
    reviewQuery.isLoading || (reviewQuery.isFetching && !review);
  const previewError = reviewQuery.isError && !review;

  const selectWeek = (weekStart: string) => {
    setSelectedWeek(weekStart);
    setImportError(null);
  };

  const runImport = () => {
    if (importedEntryId || !review || !snapshot || importWeekly.isPending) return;
    setImportError(null);
    importWeekly.mutate(
      { weekStart: selectedWeek, snapshot },
      {
        onSuccess: (result) => {
          setImportError(null);
          onOpenChange(false);
          onOpenEntry(result.entry.id);
        },
        onError: (error) => {
          setImportError(errorMessage(error));
        },
      },
    );
  };

  const openExisting = () => {
    if (!importedEntryId) return;
    onOpenChange(false);
    onOpenEntry(importedEntryId);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setImportError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[min(90dvh,48rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import from weekly review</DialogTitle>
          <DialogDescription>
            Choose a week, preview the generated review and saved note, then import a
            frozen copy of exactly what you see. Your original weekly review stays
            unchanged.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-1.5">
          <Label htmlFor="import-week">Week commencing</Label>
          <select
            id="import-week"
            value={selectedWeek}
            onChange={(event) => selectWeek(event.target.value)}
            className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-[color:var(--ui-field-fill)] px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            {weekOptions.map((option) => (
              <option key={option.weekStart} value={option.weekStart}>
                {`Week commencing ${formatWeekDate(option.weekStart)} (${option.weekStart}) · ${option.hasNote ? "Saved note" : "No saved note"}`}
              </option>
            ))}
          </select>
          {weeksQuery.isLoading ? (
            <p className="text-xs text-muted-foreground">Loading saved notes…</p>
          ) : weeksQuery.isError ? (
            <p className="text-xs text-muted-foreground">
              Could not load saved-note weeks. Recent weeks are still available.
            </p>
          ) : (storedWeeks?.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">
              No saved weekly notes yet. You can still preview generated reviews from the
              last 52 weeks.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Weeks with a saved note are labelled in the list.
            </p>
          )}
        </div>

        {importedEntryId ? (
          <div
            role="status"
            className="rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 px-3 py-2.5 text-xs leading-relaxed text-[#7A5C0E] dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10 dark:text-[#F2C744]"
          >
            This week is already imported. The existing entry will be opened instead of
            re-importing or overwriting it.
          </div>
        ) : null}

        <section
          aria-label="Weekly review preview"
          aria-busy={previewLoading}
          className="min-w-0 space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3"
        >
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h3 className="font-serif text-base font-medium">Preview</h3>
            {review ? (
              <span
                className={cn(
                  "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium",
                  review.note
                    ? "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
                    : "border-border bg-card text-muted-foreground",
                )}
              >
                {review.note ? "Saved note" : "No saved note"}
              </span>
            ) : null}
          </div>

          {previewLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading weekly review preview…
            </p>
          ) : previewError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              <span>Could not load this weekly review.</span>
              <button
                type="button"
                onClick={() => void reviewQuery.refetch()}
                className="min-h-11 rounded-lg px-2 font-semibold underline underline-offset-4"
              >
                Retry
              </button>
            </div>
          ) : !review ? (
            <p className="text-sm text-muted-foreground">
              No weekly review data for this week.
            </p>
          ) : (
            <>
              <div className="space-y-1 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">
                  {formatWeekDate(review.weekStart)} – {formatWeekDate(review.weekEnd)}
                </p>
                <p>
                  This week: {formatPercent(review.current.completionRate)} completion ·{" "}
                  {review.current.completed} done · {review.current.partial} partial ·{" "}
                  {review.current.missed} not checked in of{" "}
                  {review.current.scheduled} scheduled
                </p>
                <p>
                  Previous week: {formatPercent(review.previous.completionRate)} completion ·{" "}
                  {review.previous.completed} done · {review.previous.partial} partial ·{" "}
                  {review.previous.missed} not checked in of{" "}
                  {review.previous.scheduled} scheduled
                </p>
                <p>{deltaLabel(review.delta)}</p>
              </div>

              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                  By habit
                </h4>
                {review.habits.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No scheduled habits in this week. The generated review will note the
                    empty week.
                  </p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {review.habits.map((habit) => (
                      <li
                        key={habit.habitId}
                        className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"
                      >
                        <span className="font-medium">{habit.name}</span>
                        <span>{formatPercent(habit.current.completionRate)}</span>
                        <span className="text-muted-foreground">
                          {deltaLabel(habit.delta)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                  Context from check-ins
                </h4>
                {review.contextNotes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No notes attached this week.
                  </p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {review.contextNotes.map((note) => (
                      <li key={`${note.habitId ?? "archived"}-${note.date}`}>
                        <span className="font-medium">
                          {note.habitName ?? "Archived habit"} · {formatWeekDate(note.date)}
                        </span>
                        <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                          {note.note}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                  Saved note
                </h4>
                {review.note ? (
                  <p className="whitespace-pre-wrap wrap-anywhere text-xs">
                    {review.note}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No saved note for this week. The imported copy will include the
                    generated review only.
                  </p>
                )}
              </div>

              <details className="border-t border-border/70 pt-3">
                <summary className="cursor-pointer rounded-sm text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring/50">
                  Exactly what will be imported
                </summary>
                <pre className="mt-2 max-h-56 overflow-auto rounded-lg border border-border/70 bg-card p-2.5 text-[0.6875rem] leading-relaxed whitespace-pre-wrap wrap-anywhere">
                  {snapshot}
                </pre>
              </details>
            </>
          )}
        </section>

        {importError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            <span>{importError}</span>
            <button
              type="button"
              onClick={runImport}
              disabled={importWeekly.isPending || !snapshot}
              className="min-h-11 rounded-lg px-2 font-semibold underline underline-offset-4 disabled:opacity-50"
            >
              Retry
            </button>
          </div>
        ) : null}

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Cancel
          </button>
          {importedEntryId ? (
            <button
              type="button"
              onClick={openExisting}
              className="min-h-11 rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308]"
            >
              Open existing entry
            </button>
          ) : (
            <button
              type="button"
              onClick={runImport}
              disabled={
                previewLoading ||
                previewError ||
                !review ||
                !snapshot ||
                importWeekly.isPending
              }
              className="min-h-11 rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308] disabled:opacity-50"
            >
              {importWeekly.isPending ? "Importing…" : "Import frozen copy"}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
