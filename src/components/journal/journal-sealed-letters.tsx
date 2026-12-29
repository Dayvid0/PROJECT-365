"use client";

import { useState } from "react";
import { CalendarClock, Lock, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { JournalLetterMetadata } from "@/domain/journal";
import { errorMessage } from "@/lib/api";
import {
  useDeleteJournalEntry,
  useJournalLetters,
  useRescheduleJournalLetter,
} from "@/lib/hooks/use-journal";
import { cn } from "@/lib/utils";
import {
  dismissDueLetter,
  formatEntryDateKey,
  formatOpenDateKey,
  formatOpenInstant,
  isDueLetterDismissed,
  localDateKey,
  openDateKeyFromIso,
  shiftDateKey,
  unlockDateToIso,
} from "./journal-future";

function letterTitle(letter: JournalLetterMetadata): string {
  return letter.title?.trim() || "Untitled letter";
}

export interface JournalSealedLettersProps {
  userId: string;
  onOpenEntry?: (entryId: string) => void;
  className?: string;
}

/**
 * Shared sealed-letter surface used by the desktop Tools panel and mobile
 * Insights view. Only metadata is accepted and rendered — never a body or
 * preview — plus the due-letter notice with per-letter dismissal.
 */
export function JournalSealedLetters({
  userId,
  onOpenEntry,
  className,
}: JournalSealedLettersProps) {
  const lettersQuery = useJournalLetters(userId);
  const reschedule = useRescheduleJournalLetter(userId);
  const remove = useDeleteJournalEntry(userId);

  const sealed = Array.isArray(lettersQuery.data?.sealed)
    ? lettersQuery.data.sealed
    : [];
  const due = Array.isArray(lettersQuery.data?.due) ? lettersQuery.data.due : [];
  const visibleDue = due.filter(
    (letter) => !isDueLetterDismissed(userId, letter.id, letter.unlockAt),
  );

  const [, setDismissVersion] = useState(0);
  const [rescheduleTarget, setRescheduleTarget] =
    useState<JournalLetterMetadata | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JournalLetterMetadata | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function openReschedule(letter: JournalLetterMetadata) {
    setRescheduleError(null);
    setRescheduleDate(openDateKeyFromIso(letter.unlockAt));
    setRescheduleTarget(letter);
  }

  async function saveReschedule() {
    if (!rescheduleTarget) return;
    if (!rescheduleDate) {
      setRescheduleError("Choose a future date for this letter.");
      return;
    }
    setRescheduleError(null);
    try {
      await reschedule.mutateAsync({
        id: rescheduleTarget.id,
        unlockAt: unlockDateToIso(rescheduleDate),
      });
      setRescheduleTarget(null);
    } catch (error) {
      setRescheduleError(errorMessage(error));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(errorMessage(error));
    }
  }

  function dismissDue(letter: JournalLetterMetadata) {
    dismissDueLetter(userId, letter.id, letter.unlockAt);
    setDismissVersion((value) => value + 1);
  }

  if (sealed.length === 0 && visibleDue.length === 0) return null;

  return (
    <div className={cn("grid min-w-0 gap-4", className)}>
      {visibleDue.length > 0 ? (
        <section
          aria-label="Letters ready to open"
          className="min-w-0 rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 p-3 text-sm dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10"
        >
          <p className="text-[0.6875rem] font-semibold tracking-[0.14em] text-[#7A5C0E] uppercase dark:text-[#F2C744]">
            Letters ready to open
          </p>
          <ul className="mt-2 grid min-w-0 gap-2">
            {visibleDue.map((letter) => {
              const title = letterTitle(letter);
              return (
                <li
                  key={`${letter.id}:${letter.unlockAt}`}
                  className="min-w-0 rounded-lg border border-border/70 bg-card p-2.5"
                >
                  <p className="truncate font-serif text-base font-medium text-foreground">
                    {title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Opens {formatOpenInstant(letter.unlockAt)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {onOpenEntry ? (
                      <button
                        type="button"
                        onClick={() => onOpenEntry(letter.id)}
                        aria-label={`Open ${title}`}
                        className="inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
                      >
                        Open letter
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => dismissDue(letter)}
                      aria-label={`Dismiss notice for ${title}`}
                      className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {sealed.length > 0 ? (
        <section
          aria-label="Sealed letters"
          className="min-w-0 rounded-xl border border-border/70 bg-muted/20 p-3"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Lock className="size-4 shrink-0 text-[#7A5C0E] dark:text-[#F2C744]" aria-hidden="true" />
            <p className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Sealed letters
            </p>
          </div>
          <ul className="mt-2 grid min-w-0 gap-2">
            {sealed.map((letter) => {
              const title = letterTitle(letter);
              return (
                <li
                  key={letter.id}
                  className="min-w-0 rounded-lg border border-border/70 bg-card p-2.5"
                >
                  <p className="truncate font-serif text-base font-medium text-foreground">
                    {title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Entry {formatEntryDateKey(letter.entryDate)}
                  </p>
                  <p className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                    <CalendarClock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>Opens {formatOpenInstant(letter.unlockAt)}</span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openReschedule(letter)}
                      aria-label={`Reschedule ${title}`}
                      className="inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(letter);
                      }}
                      aria-label={`Delete ${title}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3 text-xs font-medium text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" /> Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <Dialog
        open={rescheduleTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRescheduleTarget(null);
            setRescheduleError(null);
          }
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Reschedule sealed letter</DialogTitle>
            <DialogDescription>
              {rescheduleTarget
                ? `Change when "${letterTitle(rescheduleTarget)}" opens. Only its open date changes — its contents are not touched.`
                : "Change when this letter opens."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="journal-reschedule-date" className="text-xs">
              New open date
            </Label>
            <Input
              id="journal-reschedule-date"
              type="date"
              min={shiftDateKey(localDateKey(), 1)}
              value={rescheduleDate}
              disabled={reschedule.isPending}
              onChange={(event) => {
                setRescheduleDate(event.target.value);
                setRescheduleError(null);
              }}
              className="min-h-11 min-w-0"
            />
            {rescheduleDate ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Opens {formatOpenDateKey(rescheduleDate)}
              </p>
            ) : null}
          </div>
          {rescheduleError ? (
            <p role="alert" className="text-sm text-destructive">
              {rescheduleError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              onClick={() => setRescheduleTarget(null)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={reschedule.isPending}
              onClick={() => void saveReschedule()}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308] disabled:opacity-50"
            >
              {reschedule.isPending ? "Saving…" : "Save"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete sealed letter?</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? `"${letterTitle(deleteTarget)}" cannot be read before it opens. Deleting moves it to Trash for 30 days.`
                : "This sealed letter cannot be read before it opens."}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={remove.isPending}
              onClick={() => void confirmDelete()}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-destructive px-4 text-sm font-semibold text-white transition-colors hover:bg-destructive/90 disabled:opacity-50"
            >
              {remove.isPending ? "Deleting…" : "Delete"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
