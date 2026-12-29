"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ChevronLeft,
  Download,
  History,
  Lock,
  Notebook,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import type {
  JournalEntry,
  JournalEntryDetails,
  JournalEntryVersion,
  JournalInsight,
  JournalLockStatus,
  JournalOnThisDayPreview,
  JournalSettings,
} from "@/domain/journal";
import {
  deriveJournalTitle,
  resolveEntryFeelings,
  stripMarkdownToPlain,
} from "@/domain/journal-utils";
import { apiFetch, errorMessage, WorkspaceHttpError } from "@/lib/api";
import { useGoals } from "@/lib/hooks/use-goals";
import {
  useDeleteJournalEntry,
  useDismissJournalInsight,
  useJournalEntryDetails,
  useJournalInsights,
  useJournalLockStatus,
  useJournalSettings,
  useJournalSummary,
  useLockJournal,
  useRecoverJournalPin,
  useRemoveJournalPin,
  useRestoreJournalVersion,
  useSetJournalPin,
  useUnlockJournal,
  useUpdateJournalEntry,
  useUpdateJournalSettings,
} from "@/lib/hooks/use-journal";
import { scopedRequest, useHabits } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

const BLUR_CLASS = "blur-[5px] hover:blur-none focus-visible:blur-none transition";

// Literal class strings so Tailwind can statically discover every column count.
const PIN_GRID_LAYOUT: Record<number, string> = {
  4: "grid-cols-4 max-w-[16rem]",
  5: "grid-cols-5 max-w-[20rem]",
  6: "grid-cols-6 max-w-[25rem]",
  7: "grid-cols-7 max-w-[30rem]",
  8: "grid-cols-8 max-w-[35rem]",
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function localTodayKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function formatLongDate(dateKey: string): string {
  const parts = parseDateKey(dateKey);
  if (!parts) return dateKey;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatShortDate(dateKey: string): string {
  const parts = parseDateKey(dateKey);
  if (!parts) return dateKey;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatUnlockDate(unlockAt: string | null): string {
  if (!unlockAt) return "its unlock date";
  const date = new Date(unlockAt);
  if (Number.isNaN(date.getTime())) return unlockAt;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function entryTitle(entry: {
  title?: string | null;
  bodyPlain?: string | null;
  preview?: string;
  entryDate: string;
}): string {
  const explicit = entry.title?.trim();
  if (explicit && explicit !== "Untitled entry") return explicit;
  const plain = entry.bodyPlain ?? entry.preview ?? "";
  return deriveJournalTitle(null, plain, entry.entryDate);
}

function isEntryLocked(entry: Pick<JournalEntry, "isLocked" | "unlockAt">): boolean {
  if (entry.isLocked) return true;
  if (!entry.unlockAt) return false;
  const at = Date.parse(entry.unlockAt);
  return Number.isFinite(at) && at > Date.now();
}

function wordLabel(count: number): string {
  return `${count} ${count === 1 ? "word" : "words"}`;
}

function downloadFile(filename: string, content: string, mimeType: string): void {
  if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function buildEntryMarkdown(entry: JournalEntry): string {
  const lines: string[] = ["# Journal entry", ""];
  const title = entryTitle(entry);
  lines.push(`## ${entry.entryDate} — ${title}`);
  const feelings = resolveEntryFeelings(entry.feelings, entry.feeling);
  if (feelings.length > 0) lines.push(`**Feelings:** ${feelings.join(", ")}`);
  if (typeof entry.feelingIntensity === "number") {
    lines.push(`**Feeling intensity:** ${entry.feelingIntensity}/5`);
  }
  if (typeof entry.energy === "number") lines.push(`**Energy:** ${entry.energy}/5`);
  if (entry.influences?.length) {
    lines.push(`**Influences:** ${entry.influences.join(", ")}`);
  }
  if (entry.tags.length > 0) {
    lines.push(`**Tags:** ${entry.tags.map((tag) => `#${tag}`).join(" ")}`);
  }
  lines.push("");
  if (isEntryLocked(entry)) {
    lines.push(`_Locked letter — body hidden until ${formatUnlockDate(entry.unlockAt ?? null)}._`);
  } else {
    lines.push(entry.body ?? "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function buildEntryJson(entry: JournalEntry): string {
  const locked = isEntryLocked(entry);
  return JSON.stringify(
    {
      id: entry.id,
      entryDate: entry.entryDate,
      title: entryTitle(entry),
      locked,
      unlockAt: entry.unlockAt ?? null,
      body: locked ? null : entry.body,
      feeling: entry.feeling ?? null,
      feelings: resolveEntryFeelings(entry.feelings, entry.feeling),
      feelingIntensity: entry.feelingIntensity ?? null,
      energy: entry.energy ?? null,
      influences: entry.influences ?? [],
      tags: entry.tags,
      isStarred: Boolean(entry.isStarred),
      isOneLine: Boolean(entry.isOneLine),
      linkedGoalId: entry.linkedGoalId ?? null,
      linkedHabitId: entry.linkedHabitId ?? null,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    },
    null,
    2,
  );
}

const viewerStyle: CSSProperties = {
  top: 0,
  right: 0,
  bottom: 0,
  left: "auto",
  transform: "none",
  translate: "none",
  width: "100%",
  maxWidth: "min(28rem, 100vw)",
  height: "100dvh",
  maxHeight: "100dvh",
  padding: 0,
  gap: 0,
  borderRadius: 0,
  borderLeft: "1px solid var(--border)",
  borderTop: "none",
  borderRight: "none",
  borderBottom: "none",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
};

export interface JournalEntryViewerProps {
  userId: string;
  entryId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (entry: JournalEntry) => void;
  onDeleted?: (entryId: string) => void;
  mode?: "desktop" | "mobile";
}

export function JournalEntryViewer({
  userId,
  entryId,
  open,
  onOpenChange,
  onEdit,
  onDeleted,
  mode = "desktop",
}: JournalEntryViewerProps) {
  const detailsQuery = useJournalEntryDetails(userId, open ? entryId : null, {
    enabled: open && Boolean(entryId),
  });
  const update = useUpdateJournalEntry(userId);
  const remove = useDeleteJournalEntry(userId);
  const restoreVersion = useRestoreJournalVersion(userId);
  const goalsQuery = useGoals(userId);
  const { habits } = useHabits(userId);

  const rawDetails = detailsQuery.data;
  const details: JournalEntryDetails | null =
    rawDetails &&
    typeof rawDetails === "object" &&
    "entry" in rawDetails &&
    rawDetails.entry
      ? rawDetails
      : null;
  const entry = details?.entry ?? null;
  const versions = details?.versions ?? [];

  const goals = Array.isArray(goalsQuery.data?.goals) ? goalsQuery.data.goals : [];
  const linkedGoal = entry?.linkedGoalId
    ? goals.find((goal) => goal.id === entry.linkedGoalId) ?? null
    : null;
  const linkedHabit = entry?.linkedHabitId
    ? habits.find((habit) => habit.id === entry.linkedHabitId) ?? null
    : null;

  const [showVersions, setShowVersions] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmLockedDelete, setConfirmLockedDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [starError, setStarError] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets transient viewer/dialog state when switching entries
    setShowVersions(false);
    setDeleteOpen(false);
    setConfirmLockedDelete(false);
    setDeleteError(null);
    setVersionError(null);
    setStarError(null);
  }, [entryId]);

  const handleStar = useCallback(() => {
    if (!entry || update.isPending) return;
    setStarError(null);
    update.mutate(
      {
        id: entry.id,
        isStarred: !entry.isStarred,
        ...(entry.version !== undefined ? { version: entry.version } : {}),
      },
      {
        onError: (error) => setStarError(errorMessage(error)),
      },
    );
  }, [entry, update]);

  const handleRestoreVersion = useCallback(
    (version: JournalEntryVersion) => {
      if (!entry || restoreVersion.isPending) return;
      setVersionError(null);
      restoreVersion.mutate(
        { id: entry.id, versionId: version.id },
        {
          onError: (error) => setVersionError(errorMessage(error)),
        },
      );
    },
    [entry, restoreVersion],
  );

  const handleDelete = useCallback(async () => {
    if (!entry || remove.isPending) return;
    if (isEntryLocked(entry) && !confirmLockedDelete) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync(entry.id);
      setDeleteOpen(false);
      onOpenChange(false);
      onDeleted?.(entry.id);
    } catch (error) {
      setDeleteError(errorMessage(error));
    }
  }, [confirmLockedDelete, entry, onDeleted, onOpenChange, remove]);

  const resolvedViewerStyle: CSSProperties =
    mode === "mobile"
      ? {
          ...viewerStyle,
          left: 0,
          right: 0,
          width: "100%",
          maxWidth: "100vw",
          borderLeft: "none",
        }
      : viewerStyle;

  const plainBody = entry
    ? entry.bodyPlain ?? stripMarkdownToPlain(entry.body ?? "")
    : "";
  const feelings = entry ? resolveEntryFeelings(entry.feelings, entry.feeling) : [];
  const locked = entry ? isEntryLocked(entry) : false;

  return (
    <Dialog
      open={open && Boolean(entryId)}
      onOpenChange={(next) => {
        if (!next) {
          setDeleteOpen(false);
          setConfirmLockedDelete(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="fixed z-50 bg-card text-sm/relaxed text-card-foreground shadow-2xl"
        style={resolvedViewerStyle}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border/70 px-3 py-2.5">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Back"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <DialogTitle className="min-w-0 flex-1 truncate font-serif text-lg leading-tight font-medium">
            {entry ? entryTitle(entry) : "Journal entry"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            View a private journal entry, its details, versions, and actions.
          </DialogDescription>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
          {detailsQuery.isLoading && !entry ? (
            <div className="space-y-3" aria-hidden="true">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          ) : detailsQuery.isError && !entry ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <span>Could not load this entry.</span>
              <button
                type="button"
                onClick={() => void detailsQuery.refetch()}
                className="min-h-11 rounded-lg px-2 font-semibold underline underline-offset-4"
              >
                Retry
              </button>
            </div>
          ) : !entry ? (
            <p className="text-sm text-muted-foreground">This entry could not be found.</p>
          ) : (
            <>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{formatLongDate(entry.entryDate)}</span>
                <span aria-hidden="true">·</span>
                <span>{wordLabel(entry.wordCount ?? plainBody.trim().split(/\s+/).filter(Boolean).length)}</span>
                {entry.isStarred ? (
                  <span className="inline-flex items-center gap-1 font-medium text-[#7A5C0E] dark:text-[#F2C744]">
                    <Star className="size-3.5 fill-current" aria-hidden="true" /> Starred
                  </span>
                ) : null}
              </div>

              {locked ? (
                <div className="flex items-start gap-2 rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 px-3 py-3 text-sm text-[#7A5C0E] dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10 dark:text-[#F2C744]">
                  <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>
                    This letter is locked. Its body will be available on{" "}
                    {formatUnlockDate(entry.unlockAt ?? null)}.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-border/70 bg-card p-3">
                  <p className="font-serif text-base leading-7 break-words whitespace-pre-wrap">
                    {plainBody || "This entry has no body text."}
                  </p>
                </div>
              )}

              {feelings.length > 0 ||
              typeof entry.feelingIntensity === "number" ||
              typeof entry.energy === "number" ||
              (entry.influences?.length ?? 0) > 0 ||
              entry.tags.length > 0 ||
              linkedGoal ||
              linkedHabit ||
              entry.linkedGoalId ||
              entry.linkedHabitId ? (
                <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/20 p-3">
                  {feelings.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                        Feelings
                      </span>
                      {feelings.map((feeling) => (
                        <span
                          key={feeling}
                          className="inline-flex items-center rounded-full border border-[#E2B72A] bg-[#FBEFC0] px-2.5 py-0.5 text-xs font-medium text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
                        >
                          {capitalize(feeling)}
                        </span>
                      ))}
                      {typeof entry.feelingIntensity === "number" ? (
                        <span className="text-xs text-muted-foreground">
                          Intensity {entry.feelingIntensity}/5
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {typeof entry.energy === "number" ? (
                    <p className="text-xs text-muted-foreground">
                      Energy: <span className="font-medium text-foreground">{entry.energy}/5</span>
                    </p>
                  ) : null}
                  {(entry.influences?.length ?? 0) > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                        Influences
                      </span>
                      {(entry.influences ?? []).map((influence) => (
                        <span
                          key={influence}
                          className="inline-flex items-center rounded-full border border-border/70 bg-card px-2 py-0.5 text-[0.6875rem] font-medium capitalize"
                        >
                          {influence}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {entry.tags.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                        Tags
                      </span>
                      {entry.tags.map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium text-[#7A5C0E] dark:text-[#F2C744]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {entry.linkedGoalId || linkedGoal ? (
                    <p className="text-xs text-muted-foreground">
                      Linked goal:{" "}
                      <span className="font-medium text-foreground">
                        {linkedGoal?.title ?? "Goal"}
                      </span>
                    </p>
                  ) : null}
                  {entry.linkedHabitId || linkedHabit ? (
                    <p className="text-xs text-muted-foreground">
                      Linked habit:{" "}
                      <span className="font-medium text-foreground">
                        {linkedHabit?.name ?? "Habit"}
                      </span>
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2" role="group" aria-label="Entry actions">
                <button
                  type="button"
                  onClick={() => {
                    onEdit?.(entry);
                    onOpenChange(false);
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
                >
                  <Pencil className="size-4" aria-hidden="true" /> Edit
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(entry.isStarred)}
                  disabled={update.isPending}
                  onClick={handleStar}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors disabled:opacity-50",
                    entry.isStarred
                      ? "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
                      : "border-border bg-card hover:bg-muted",
                  )}
                >
                  <Star
                    className={cn("size-4", entry.isStarred && "fill-current")}
                    aria-hidden="true"
                  />
                  {entry.isStarred ? "Starred" : "Star"}
                </button>
                <button
                  type="button"
                  aria-expanded={showVersions}
                  onClick={() => setShowVersions((value) => !value)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
                >
                  <History className="size-4" aria-hidden="true" /> Version history
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `ethos-journal-${entry.entryDate}.md`,
                      buildEntryMarkdown(entry),
                      "text/markdown;charset=utf-8",
                    )
                  }
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
                >
                  <Download className="size-4" aria-hidden="true" /> Export Markdown
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `ethos-journal-${entry.entryDate}.json`,
                      buildEntryJson(entry),
                      "application/json;charset=utf-8",
                    )
                  }
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
                >
                  <Download className="size-4" aria-hidden="true" /> Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmLockedDelete(false);
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 px-3 text-sm font-medium text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="size-4" aria-hidden="true" /> Delete
                </button>
              </div>

              {starError ? (
                <p role="alert" className="text-sm text-destructive">
                  {starError}
                </p>
              ) : null}

              {showVersions ? (
                <section
                  aria-label="Version history"
                  className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3"
                >
                  <h3 className="font-serif text-base font-medium">Version history</h3>
                  {versionError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {versionError}
                    </p>
                  ) : null}
                  {versions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No saved versions yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {versions.map((version) => (
                        <li
                          key={version.id}
                          className="rounded-lg border border-border/70 bg-card p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">
                              v{version.version} · {formatDateTime(version.savedAt)}
                            </span>
                            <button
                              type="button"
                              disabled={restoreVersion.isPending || locked}
                              onClick={() => handleRestoreVersion(version)}
                              className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#7A5C0E] underline underline-offset-4 disabled:opacity-50 dark:text-[#F2C744]"
                            >
                              <RotateCcw className="size-3.5" aria-hidden="true" /> Restore
                            </button>
                          </div>
                          {version.title ? (
                            <p className="text-sm font-medium">{version.title}</p>
                          ) : null}
                          <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                            {locked ? "Version body is hidden while this letter is locked." : version.body}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">
                    Restoring a version replaces the current title and body.
                  </p>
                </section>
              ) : null}
            </>
          )}
        </div>

        <Dialog
          open={deleteOpen}
          onOpenChange={(next) => {
            setDeleteOpen(next);
            if (!next) {
              setConfirmLockedDelete(false);
              setDeleteError(null);
            }
          }}
        >
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Move entry to Trash?</DialogTitle>
              <DialogDescription>
                This entry will be kept in Trash for 30 days. You can restore it from the
                archive Trash view before then.
              </DialogDescription>
            </DialogHeader>
            {entry && isEntryLocked(entry) ? (
              <div className="space-y-2 rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 p-3 text-xs leading-relaxed text-[#7A5C0E] dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10 dark:text-[#F2C744]">
                <p>
                  This letter is still locked. Its hidden body is not shown here. Deleting it
                  moves the locked letter to Trash for 30 days.
                </p>
                <label className="flex min-h-11 items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={confirmLockedDelete}
                    onChange={(event) => setConfirmLockedDelete(event.target.checked)}
                    className="size-4 accent-[#7A5C0E]"
                  />
                  I understand this locked letter will be moved to Trash
                </label>
              </div>
            ) : null}
            {deleteError ? (
              <p role="alert" className="text-sm text-destructive">
                {deleteError}
              </p>
            ) : null}
            <DialogFooter>
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  remove.isPending ||
                  Boolean(entry && isEntryLocked(entry) && !confirmLockedDelete)
                }
                onClick={() => void handleDelete()}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-destructive px-4 text-sm font-semibold text-white transition-colors hover:bg-destructive/90 disabled:opacity-50"
              >
                {remove.isPending ? "Moving…" : "Delete"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

function insightExplanation(insight: JournalInsight): string {
  if (insight.kind === "habit_mood") {
    const habitName =
      typeof insight.metadata.habitName === "string"
        ? insight.metadata.habitName
        : "this habit";
    return `This compares your positive-mood days when you completed ${habitName} with days you did not. It only appears with at least 20 overlapping days, at least 8 days in each group, and at least a 15 percentage-point gap.`;
  }
  if (insight.kind === "anxious_time_of_month") {
    return "This compares the share of anxious days in each part of the month. It only appears with at least 6 anxious days and a rate at least 1.5× higher than the rest of the month.";
  }
  return "This insight comes from deterministic rules over your journal entries.";
}

export interface JournalInsightsCardProps {
  userId: string;
  className?: string;
}

export function JournalInsightsCard({ userId, className }: JournalInsightsCardProps) {
  const insightsQuery = useJournalInsights(userId);
  const dismiss = useDismissJournalInsight(userId);
  const insights = Array.isArray(insightsQuery.data) ? insightsQuery.data : [];

  if (insights.length === 0) return null;

  return (
    <section
      aria-label="Journal insights"
      className={cn("min-w-0 w-full max-w-full space-y-2", className)}
    >
      {insights.map((insight) => (
        <article
          key={insight.id}
          className="min-w-0 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
        >
          <p className="text-[0.6875rem] font-semibold tracking-[0.14em] text-[#7A5C0E] uppercase dark:text-[#F2C744]">
            Pattern spotted
          </p>
          <h3 className="mt-1 font-serif text-lg leading-snug font-medium">{insight.title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{insight.body}</p>
          <details className="mt-2 min-w-0">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-[#7A5C0E] underline underline-offset-4 dark:text-[#F2C744]">
              Why am I seeing this?
            </summary>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {insightExplanation(insight)}
            </p>
          </details>
          <div className="mt-1 flex justify-end">
            <button
              type="button"
              disabled={dismiss.isPending}
              onClick={() => dismiss.mutate(insight.id)}
              aria-label={`Dismiss insight: ${insight.title}`}
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50"
            >
              Dismiss
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}

function onThisDayLabel(entryDate: string, now = new Date()): string {
  const parts = parseDateKey(entryDate);
  if (!parts) return "1 YEAR AGO";
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const monthsDiff = (todayYear - parts.year) * 12 + (todayMonth - parts.month);
  const sameDay = todayDay === parts.day;
  if (monthsDiff >= 12 && sameDay) {
    const years = todayYear - parts.year;
    return `${years} ${years === 1 ? "YEAR" : "YEARS"} AGO`;
  }
  if (monthsDiff >= 1) {
    const months = monthsDiff === 1 ? 1 : monthsDiff;
    return `${months} ${months === 1 ? "MONTH" : "MONTHS"} AGO`;
  }
  return "1 YEAR AGO";
}

export interface JournalOnThisDayCardProps {
  userId: string;
  preview?: JournalOnThisDayPreview | null;
  onOpenEntry: (entryId: string) => void;
  blurPreviews?: boolean;
  className?: string;
}

export function JournalOnThisDayCard({
  userId,
  preview,
  onOpenEntry,
  blurPreviews,
  className,
}: JournalOnThisDayCardProps) {
  const summaryQuery = useJournalSummary(userId, undefined, {
    enabled: preview === undefined,
  });
  const rawSummary = summaryQuery.data;
  const summaryPreview =
    rawSummary && typeof rawSummary === "object" && "onThisDay" in rawSummary
      ? rawSummary.onThisDay ?? null
      : null;
  const item = preview === undefined ? summaryPreview : preview;

  if (!item) return null;

  const title = entryTitle({
    title: item.title,
    preview: item.preview,
    entryDate: item.entryDate,
  });
  const blurClass = blurPreviews ? BLUR_CLASS : undefined;

  return (
    <section
      aria-label="On this day"
      className={cn(
        "min-w-0 w-full max-w-full rounded-2xl border border-[#EAD9A8] bg-[#FBF3DE]/70 p-4 shadow-sm dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onOpenEntry(item.id)}
        className="block w-full min-w-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <p className="text-[0.625rem] font-semibold tracking-[0.14em] text-[#7A5C0E] uppercase dark:text-[#F2C744]">
          On this day · {onThisDayLabel(item.entryDate)}
        </p>
        <span
          tabIndex={blurPreviews ? 0 : undefined}
          className={cn(
            "mt-1 block font-serif text-lg leading-snug font-medium",
            blurClass,
          )}
        >
          {title}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{formatShortDate(item.entryDate)}</span>
          {item.feelings.length > 0 ? (
            <span>· {item.feelings.map(capitalize).join(", ")}</span>
          ) : null}
          <span>· {wordLabel(item.wordCount)}</span>
        </span>
        {item.isLocked ? (
          <span className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            Locked until {formatUnlockDate(item.unlockAt)}
          </span>
        ) : (
          <span
            tabIndex={blurPreviews ? 0 : undefined}
            className={cn(
              "mt-2 line-clamp-2 block text-xs leading-relaxed text-muted-foreground",
              blurClass,
            )}
          >
            {item.preview}
          </span>
        )}
      </button>
    </section>
  );
}

function secondsFromUntil(value: string | null | undefined): number {
  if (!value) return 0;
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}:${pad2(seconds)}`;
}

export interface JournalUnlockCardProps {
  userId: string;
  onVerified?: () => void;
  titleId?: string;
  descriptionId?: string;
}

export function JournalUnlockCard({
  userId,
  onVerified,
  titleId = "journal-unlock-title",
  descriptionId = "journal-unlock-description",
}: JournalUnlockCardProps) {
  const lockStatusQuery = useJournalLockStatus(userId);
  const unlock = useUnlockJournal(userId);
  const recover = useRecoverJournalPin(userId);

  const rawStatus = lockStatusQuery.data;
  const status: JournalLockStatus | null =
    rawStatus && typeof rawStatus === "object" && "locked" in rawStatus
      ? rawStatus
      : null;

  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [mode, setMode] = useState<"pin" | "recover">("pin");
  const [password, setPassword] = useState("");
  const [confirmRecover, setConfirmRecover] = useState(false);
  const [recoverError, setRecoverError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const fromStatus = status?.retryAfterSeconds
      ? status.retryAfterSeconds
      : secondsFromUntil(status?.pinLockedUntil);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs countdown from server lockout status
    if (fromStatus > 0) setSecondsLeft(fromStatus);
  }, [status?.pinLockedUntil, status?.retryAfterSeconds]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  const lockedOut = secondsLeft > 0;
  const pending = unlock.isPending || recover.isPending;
  const busy = pending || verified;
  const boxCount = Math.min(Math.max(pin.length, 4), 8);
  const pinValid = /^\d{4,8}$/.test(pin);
  const activeIndex = Math.min(Math.max(pin.length - 1, 0), boxCount - 1);

  async function handleUnlock(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pinValid || lockedOut || busy) return;
    setError(null);
    try {
      await unlock.mutateAsync(pin);
      setVerified(true);
      onVerified?.();
    } catch (caught) {
      if (caught instanceof WorkspaceHttpError) {
        const payload = (caught.payload ?? {}) as {
          code?: string;
          reason?: string;
          retryAfterSeconds?: number;
          lockedUntil?: string | null;
          attemptsRemaining?: number;
          lockedOut?: boolean;
        };
        const code = payload.code ?? caught.code;
        if (code === "LOCKED_OUT" || payload.reason === "LOCKED_OUT") {
          const remaining =
            payload.retryAfterSeconds ?? secondsFromUntil(payload.lockedUntil);
          if (remaining > 0) setSecondsLeft(remaining);
          setError("Too many attempts. Try again when the countdown ends.");
          setPin("");
          return;
        }
        if (code === "INVALID_PIN" || payload.reason === "INVALID_PIN") {
          const remaining = payload.attemptsRemaining;
          setError(
            typeof remaining === "number"
              ? `Incorrect PIN. ${remaining} ${remaining === 1 ? "attempt" : "attempts"} remaining.`
              : "Incorrect PIN.",
          );
          if (payload.lockedOut) {
            const remainingSeconds =
              payload.retryAfterSeconds ?? secondsFromUntil(payload.lockedUntil);
            if (remainingSeconds > 0) setSecondsLeft(remainingSeconds);
          }
          setPin("");
          return;
        }
        if (code === "NO_PIN" || payload.reason === "NO_PIN") {
          void lockStatusQuery.refetch();
          setVerified(true);
          onVerified?.();
          return;
        }
      }
      setError(errorMessage(caught));
      setPin("");
    }
  }

  async function handleRecover(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || !confirmRecover || busy) return;
    setRecoverError(null);
    try {
      await recover.mutateAsync({ password, confirm: true });
      setPassword("");
      setConfirmRecover(false);
      setVerified(true);
      onVerified?.();
    } catch (caught) {
      setRecoverError(errorMessage(caught));
    }
  }

  function handleNoPinOpen() {
    if (busy) return;
    setVerified(true);
    onVerified?.();
  }

  return (
    <div className="p-6 sm:p-9">
      <div className="flex items-center gap-2 text-[#F2C744]">
        <Notebook className="size-5" aria-hidden="true" />
        <span className="text-xs font-semibold tracking-[0.18em] uppercase sm:text-sm">
          ETHOS
        </span>
      </div>
      <h1
        id={titleId}
        className="mt-4 font-serif text-3xl font-semibold tracking-tight text-[#f8f3e8] sm:text-4xl"
      >
        Unlock journal
      </h1>
      <p
        id={descriptionId}
        className="mt-3 text-sm leading-relaxed text-[#d6cfbf] sm:text-base"
      >
        Your journal is private and locked. Enter your PIN to continue.
      </p>

      {status && !status.hasPin ? (
        <div className="mt-7 space-y-4">
          <p className="text-sm leading-relaxed text-[#d6cfbf]">
            No journal PIN is set on this account.
          </p>
          <button
            type="button"
            onClick={handleNoPinOpen}
            disabled={busy}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2C744] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Open journal
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : mode === "pin" ? (
        <form onSubmit={(event) => void handleUnlock(event)} className="mt-7">
          <label
            htmlFor="journal-unlock-pin"
            className="block text-[0.6875rem] font-semibold tracking-[0.14em] text-[#b8b09d] uppercase"
          >
            Journal PIN
          </label>
          <div
            className={cn(
              "mx-auto mt-2.5 grid gap-2 sm:gap-3",
              PIN_GRID_LAYOUT[boxCount],
            )}
            onClick={() => pinInputRef.current?.focus()}
          >
            {Array.from({ length: boxCount }, (_, index) => {
              const filled = index < pin.length;
              const active = !lockedOut && !busy && index === activeIndex;
              return (
                <span
                  key={index}
                  aria-hidden="true"
                  data-pin-index={index}
                  className={cn(
                    "pin-box w-full",
                    filled && "is-filled",
                    active && "is-active",
                  )}
                >
                  {filled ? (
                    <span className="size-2 rounded-full bg-[#f8f3e8]" />
                  ) : null}
                </span>
              );
            })}
          </div>
          <input
            ref={pinInputRef}
            id="journal-unlock-pin"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={8}
            value={pin}
            disabled={lockedOut || busy}
            onChange={(event) =>
              setPin(event.target.value.replace(/\D/g, "").slice(0, 8))
            }
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "journal-unlock-error" : "journal-unlock-hint"}
            aria-label="Journal PIN"
            className="sr-only"
          />
          <p id="journal-unlock-hint" className="mt-2.5 text-xs text-[#a9a08c]">
            4–8 digits
          </p>
          {lockedOut ? (
            <p
              role="status"
              aria-live="polite"
              className="mt-3 text-sm text-[#fca5a5]"
            >
              Try again in {formatCountdown(secondsLeft)}.
            </p>
          ) : null}
          {error ? (
            <p id="journal-unlock-error" role="alert" className="mt-3 text-sm text-[#fca5a5]">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={!pinValid || lockedOut || busy}
            aria-busy={pending || verified}
            className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2C744] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{busy ? "Unlocking…" : "Unlock journal"}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
          <div className="mt-5 text-center">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode("recover");
                setError(null);
              }}
              className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-[#F2C744] underline underline-offset-4 transition-colors hover:text-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2C744] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Forgot PIN? Recover with account
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={(event) => void handleRecover(event)} className="mt-7 space-y-4">
          <div className="grid gap-1.5">
            <label
              htmlFor="journal-recover-password"
              className="text-[0.6875rem] font-semibold tracking-[0.14em] text-[#b8b09d] uppercase"
            >
              Account password
            </label>
            <Input
              id="journal-recover-password"
              type="password"
              autoComplete="current-password"
              value={password}
              disabled={busy}
              onChange={(event) => setPassword(event.target.value)}
              className="min-h-11 border-[#4a463a] bg-[#1c1a15] text-base text-[#f8f3e8] placeholder:text-[#8f8674] focus-visible:border-[#F2C744] focus-visible:ring-[#F2C744]/25"
            />
          </div>
          <label className="flex min-h-11 items-start gap-2.5 text-sm text-[#d6cfbf]">
            <input
              type="checkbox"
              checked={confirmRecover}
              disabled={busy}
              onChange={(event) => setConfirmRecover(event.target.checked)}
              className="mt-1 size-4 accent-[#F2C744]"
            />
            <span>I understand this removes my journal PIN from the account.</span>
          </label>
          {recoverError ? (
            <p role="alert" className="text-sm text-[#fca5a5]">
              {recoverError}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={!password || !confirmRecover || busy}
            aria-busy={pending || verified}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2C744] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{recover.isPending || verified ? "Recovering…" : "Recover journal"}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
          <div className="text-center">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode("pin");
                setRecoverError(null);
              }}
              className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-[#d6cfbf] underline underline-offset-4 transition-colors hover:text-[#f8f3e8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2C744] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Back to PIN
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export interface JournalPinUnlockScreenProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnlocked?: () => void;
}

export function JournalPinUnlockScreen({
  userId,
  open,
  onOpenChange,
  onUnlocked,
}: JournalPinUnlockScreenProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-w-lg gap-0 overflow-hidden p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>Unlock journal</DialogTitle>
          <DialogDescription>
            Your journal is private and locked. Enter your PIN to continue.
          </DialogDescription>
        </DialogHeader>
        <JournalUnlockCard
          userId={userId}
          onVerified={() => {
            onOpenChange(false);
            onUnlocked?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export interface JournalPrivacySettingsDialogProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLocked?: () => void;
}

export function JournalPrivacySettingsDialog({
  userId,
  open,
  onOpenChange,
  onLocked,
}: JournalPrivacySettingsDialogProps) {
  const settingsQuery = useJournalSettings(userId);
  const update = useUpdateJournalSettings(userId);
  const setPinMutation = useSetJournalPin(userId);
  const removePin = useRemoveJournalPin(userId);
  const lock = useLockJournal(userId);

  const rawSettings = settingsQuery.data;
  const settings: JournalSettings | null =
    rawSettings && typeof rawSettings === "object" && "hasPin" in rawSettings
      ? rawSettings
      : null;

  const [editingPin, setEditingPin] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const hasPin = settings?.hasPin ?? false;
  const busy =
    update.isPending || setPinMutation.isPending || removePin.isPending || lock.isPending;
  const timeoutOptions = useMemo(() => {
    const base = [1, 5, 15, 30, 60, 240];
    const current = settings?.lockTimeoutMinutes;
    if (typeof current === "number" && !base.includes(current)) {
      return [...base, current].sort((a, b) => a - b);
    }
    return base;
  }, [settings?.lockTimeoutMinutes]);

  useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears transient PIN form when settings close
      setEditingPin(false);
      setPin("");
      setConfirmPin("");
      setPinError(null);
      setConfirmRemove(false);
      setActionError(null);
    }
  }, [open]);

  async function handleSavePin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{4,8}$/.test(pin)) {
      setPinError("PIN must be 4–8 digits.");
      return;
    }
    if (pin !== confirmPin) {
      setPinError("PIN confirmation does not match.");
      return;
    }
    setPinError(null);
    setActionError(null);
    try {
      await setPinMutation.mutateAsync({ pin, confirmPin });
      setEditingPin(false);
      setPin("");
      setConfirmPin("");
    } catch (caught) {
      setPinError(errorMessage(caught));
    }
  }

  async function handleRemovePin() {
    if (removePin.isPending) return;
    setActionError(null);
    try {
      await removePin.mutateAsync();
      setConfirmRemove(false);
      setEditingPin(false);
      setPin("");
      setConfirmPin("");
    } catch (caught) {
      setActionError(errorMessage(caught));
    }
  }

  async function handleLockNow() {
    if (lock.isPending) return;
    setActionError(null);
    try {
      await lock.mutateAsync();
      onOpenChange(false);
      onLocked?.();
    } catch (caught) {
      setActionError(errorMessage(caught));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>PIN &amp; privacy settings</DialogTitle>
          <DialogDescription>
            Control journal locking, preview privacy, reminders, and streak sharing.
          </DialogDescription>
        </DialogHeader>

        <p className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          A journal PIN locks access to the journal screen on this account. It does
          not encrypt entries — entry text is not encrypted by the PIN.
        </p>

        {settingsQuery.isLoading && !settings ? (
          <div className="space-y-2" aria-hidden="true">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : (
          <div className="space-y-4">
            {hasPin ? (
            <section className="space-y-2 rounded-xl border border-border/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-serif text-base font-medium">Journal PIN</h3>
                  <p className="text-xs text-muted-foreground">
                    A PIN is set for this journal.
                  </p>
                </div>
                {!editingPin ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPin(true);
                      setPinError(null);
                      setConfirmRemove(false);
                    }}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border px-3 text-xs font-medium hover:bg-muted"
                  >
                    Change PIN
                  </button>
                ) : null}
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">
                This PIN locks access to the journal screen. It does not encrypt
                entries — your entry text itself is not encrypted by the PIN.
              </p>

              {editingPin ? (
                <form onSubmit={(event) => void handleSavePin(event)} className="space-y-2">
                  <div className="grid gap-1.5">
                    <label htmlFor="journal-settings-pin" className="text-xs font-medium">
                      {hasPin ? "New PIN" : "Set PIN"}
                    </label>
                    <Input
                      id="journal-settings-pin"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      value={pin}
                      disabled={busy}
                      onChange={(event) =>
                        setPin(event.target.value.replace(/\D/g, "").slice(0, 8))
                      }
                      className="min-h-11 text-base"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <label htmlFor="journal-settings-pin-confirm" className="text-xs font-medium">
                      Confirm PIN
                    </label>
                    <Input
                      id="journal-settings-pin-confirm"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      value={confirmPin}
                      disabled={busy}
                      onChange={(event) =>
                        setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 8))
                      }
                      className="min-h-11 text-base"
                    />
                  </div>
                  <p className="text-[0.6875rem] text-muted-foreground">Use 4–8 digits.</p>
                  {pinError ? (
                    <p role="alert" className="text-xs text-destructive">
                      {pinError}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={busy || !pin || !confirmPin}
                      className="inline-flex min-h-11 items-center rounded-xl bg-[#F2C744] px-3 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308] disabled:opacity-50"
                    >
                      {hasPin ? "Update PIN" : "Set PIN"}
                    </button>
                    {hasPin ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditingPin(false);
                          setPin("");
                          setConfirmPin("");
                          setPinError(null);
                        }}
                        className="inline-flex min-h-11 items-center rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted"
                      >
                        Cancel
                      </button>
                    ) : null}
                  </div>
                </form>
              ) : null}

              {confirmRemove ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
                  <span>Remove the PIN? Your journal will no longer be locked.</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemovePin()}
                    className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold underline underline-offset-4"
                  >
                    Confirm remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(false)}
                    className="inline-flex min-h-11 items-center rounded-lg px-2 font-medium"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmRemove(true)}
                    className="inline-flex min-h-11 items-center rounded-xl border border-destructive/30 px-3 text-xs font-medium text-destructive hover:bg-destructive/10"
                  >
                    Remove PIN
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLockNow()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-medium hover:bg-muted"
                  >
                    <Lock className="size-3.5" aria-hidden="true" /> Lock journal now
                  </button>
                </div>
              )}
            </section>
            ) : null}

            <section className="space-y-3 rounded-xl border border-border/70 p-3">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="journal-settings-timeout" className="text-sm font-medium">
                  Lock timeout
                </label>
                <select
                  id="journal-settings-timeout"
                  value={settings?.lockTimeoutMinutes ?? 5}
                  disabled={busy || !settings}
                  onChange={(event) =>
                    update.mutate({ lockTimeoutMinutes: Number(event.target.value) })
                  }
                  className="min-h-11 rounded-xl border border-border bg-card px-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {timeoutOptions.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} {minutes === 1 ? "minute" : "minutes"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex min-h-11 items-center justify-between gap-3">
                  <label htmlFor="journal-settings-blur" className="text-sm font-medium">
                    Blur previews
                  </label>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {settings?.blurPreviews ? "On" : "Off"}
                    </span>
                    <Switch
                      id="journal-settings-blur"
                      checked={settings?.blurPreviews ?? false}
                      disabled={busy || !settings}
                      onCheckedChange={(checked) => update.mutate({ blurPreviews: checked })}
                      aria-label="Blur previews"
                      aria-describedby="journal-settings-blur-description"
                    />
                  </div>
                </div>
                <p
                  id="journal-settings-blur-description"
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  Blur only hides entry previews on screen. It is not encryption —
                  anyone who can open or unlock an entry can read it.
                </p>
              </div>

              <div className="flex min-h-11 items-center justify-between gap-3">
                <label htmlFor="journal-settings-reminder" className="text-sm font-medium">
                  Daily reminder
                </label>
                <Switch
                  id="journal-settings-reminder"
                  checked={settings?.reminderEnabled ?? false}
                  disabled={busy || !settings}
                  onCheckedChange={(checked) =>
                    update.mutate({
                      reminderEnabled: checked,
                      ...(checked && !settings?.reminderTime
                        ? { reminderTime: "20:00" }
                        : {}),
                    })
                  }
                  aria-label="Daily reminder"
                />
              </div>

              <div className="grid gap-1.5">
                <label htmlFor="journal-settings-reminder-time" className="text-xs font-medium text-muted-foreground">
                  Reminder time
                </label>
                <Input
                  id="journal-settings-reminder-time"
                  type="time"
                  value={settings?.reminderTime ?? "20:00"}
                  disabled={busy || !settings}
                  onChange={(event) =>
                    update.mutate({ reminderTime: event.target.value || null })
                  }
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>
            </section>

            <section className="space-y-2 rounded-xl border border-border/70 p-3">
              <div className="flex min-h-11 items-start justify-between gap-3">
                <div className="min-w-0">
                  <label htmlFor="journal-settings-share-streak" className="text-sm font-medium">
                    Share only streak with accountability partners
                  </label>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Off by default. Only your streak is shared, never entry text.
                  </p>
                </div>
                <Switch
                  id="journal-settings-share-streak"
                  checked={settings?.shareStreakOnly ?? false}
                  disabled={busy || !settings}
                  onCheckedChange={(checked) =>
                    update.mutate({ shareStreakOnly: checked })
                  }
                  aria-label="Share only streak with accountability partners"
                />
              </div>
            </section>

            {actionError ? (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function buildRangeMarkdown(
  entries: JournalEntry[],
  from: string,
  to: string,
): string {
  const lines: string[] = ["# Journal", ""];
  if (from || to) {
    lines.push(`_Range: ${from || "beginning"} to ${to || "today"}_`, "");
  }
  if (entries.length === 0) lines.push("_No entries in this range._");
  const sorted = [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  for (const entry of sorted) {
    const title = entry.title?.trim();
    lines.push(`## ${entry.entryDate}${title ? ` — ${title}` : ""}`);
    const feelings = resolveEntryFeelings(entry.feelings, entry.feeling);
    if (feelings.length > 0) lines.push(`**Feelings:** ${feelings.join(", ")}`);
    if (typeof entry.energy === "number") lines.push(`**Energy:** ${entry.energy}/5`);
    if (entry.tags.length > 0) {
      lines.push(`**Tags:** ${entry.tags.map((tag) => `#${tag}`).join(" ")}`);
    }
    lines.push("");
    if (isEntryLocked(entry)) {
      lines.push(`_Locked letter — body hidden until ${formatUnlockDate(entry.unlockAt ?? null)}._`);
    } else {
      lines.push(entry.body ?? "");
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function buildRangeJson(entries: JournalEntry[], from: string, to: string): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      range: { from: from || null, to: to || null },
      entries: entries.map((entry) => {
        const locked = isEntryLocked(entry);
        return {
          id: entry.id,
          entryDate: entry.entryDate,
          title: entryTitle(entry),
          locked,
          body: locked ? null : entry.body,
          feeling: entry.feeling ?? null,
          feelings: resolveEntryFeelings(entry.feelings, entry.feeling),
          feelingIntensity: entry.feelingIntensity ?? null,
          energy: entry.energy ?? null,
          influences: entry.influences ?? [],
          tags: entry.tags,
          isStarred: Boolean(entry.isStarred),
          isOneLine: Boolean(entry.isOneLine),
          linkedGoalId: entry.linkedGoalId ?? null,
          linkedHabitId: entry.linkedHabitId ?? null,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
        };
      }),
    },
    null,
    2,
  );
}

function buildRangePrintHtml(entries: JournalEntry[], from: string, to: string): string {
  const sorted = [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  const sections = sorted
    .map((entry) => {
      const locked = isEntryLocked(entry);
      const title = escapeHtml(entryTitle(entry));
      const body = locked
        ? `<p class="locked">Locked letter — body hidden until ${escapeHtml(
            formatUnlockDate(entry.unlockAt ?? null),
          )}.</p>`
        : `<pre>${escapeHtml(entry.body ?? "")}</pre>`;
      const feelings = resolveEntryFeelings(entry.feelings, entry.feeling);
      const meta: string[] = [];
      if (feelings.length > 0) meta.push(`Feelings: ${escapeHtml(feelings.join(", "))}`);
      if (typeof entry.energy === "number") meta.push(`Energy: ${entry.energy}/5`);
      if (entry.tags.length > 0) {
        meta.push(`Tags: ${escapeHtml(entry.tags.map((tag) => `#${tag}`).join(" "))}`);
      }
      return `<article><h2>${escapeHtml(entry.entryDate)} — ${title}</h2>${
        meta.length > 0 ? `<p class="meta">${meta.join(" · ")}</p>` : ""
      }${body}</article>`;
    })
    .join("");
  const range =
    from || to
      ? `<p class="meta">Range: ${escapeHtml(from || "beginning")} to ${escapeHtml(
          to || "today",
        )}</p>`
      : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Journal export</title><style>
body{font-family:Georgia,serif;color:#1c1b18;margin:2rem;line-height:1.55}
h1{font-size:1.75rem;margin:0 0 .5rem}
h2{font-size:1.1rem;margin:1.5rem 0 .25rem;break-after:avoid}
.meta{font-family:system-ui,sans-serif;font-size:.75rem;color:#6b6658;margin:0 0 .5rem}
pre{font-family:inherit;white-space:pre-wrap;word-wrap:break-word;margin:.5rem 0 0}
.locked{font-style:italic;color:#7a5c0e}
article{break-inside:avoid-page}
</style></head><body><h1>Journal</h1>${range}${
    sections || "<p>No entries in this range.</p>"
  }</body></html>`;
}

export interface JournalExportDialogProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function JournalExportDialog({ userId, open, onOpenChange }: JournalExportDialogProps) {
  const today = useMemo(() => localTodayKey(), []);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const invalidRange = Boolean(from && to && from > to);

  const entriesQuery = useQuery({
    queryKey: ["workspace", userId, "journal", "export-range", from, to] as const,
    queryFn: () => {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const qs = params.toString();
      return apiFetch<{ entries: JournalEntry[] }>(
        `/api/workspace/journal${qs ? `?${qs}` : ""}`,
        scopedRequest(userId),
      );
    },
    networkMode: "always",
    enabled: open && !invalidRange,
  });

  useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears transient export error when dialog closes
      setActionError(null);
    }
  }, [open]);

  const entries = useMemo(() => {
    const list = entriesQuery.data?.entries;
    return Array.isArray(list) ? list : [];
  }, [entriesQuery.data]);
  const lockedCount = useMemo(
    () => entries.filter((entry) => isEntryLocked(entry)).length,
    [entries],
  );
  const rangeFilename = `${from || "all"}-to-${to || today}`;

  function handleMarkdown() {
    setActionError(null);
    downloadFile(
      `ethos-journal-${rangeFilename}.md`,
      buildRangeMarkdown(entries, from, to),
      "text/markdown;charset=utf-8",
    );
  }

  function handleJson() {
    setActionError(null);
    downloadFile(
      `ethos-journal-${rangeFilename}.json`,
      buildRangeJson(entries, from, to),
      "application/json;charset=utf-8",
    );
  }

  function handlePrint() {
    setActionError(null);
    if (typeof window === "undefined") return;
    const win = window.open("", "_blank");
    if (!win) {
      setActionError("Allow pop-ups to print or save your journal as PDF.");
      return;
    }
    win.document.open();
    win.document.write(buildRangePrintHtml(entries, from, to));
    win.document.close();
    win.focus();
    win.print();
  }

  const busy = entriesQuery.isLoading || entriesQuery.isFetching || invalidRange;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Export journal</DialogTitle>
          <DialogDescription>
            Download a range of your entries as Markdown or JSON, or print a clean PDF.
            Locked letters are exported without their body.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1.5">
            <label htmlFor="journal-export-from" className="text-xs font-medium">
              From
            </label>
            <Input
              id="journal-export-from"
              type="date"
              value={from}
              max={to || today}
              onChange={(event) => setFrom(event.target.value)}
              className="min-h-11 min-w-0 text-base sm:text-sm"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="journal-export-to" className="text-xs font-medium">
              To
            </label>
            <Input
              id="journal-export-to"
              type="date"
              value={to}
              min={from || undefined}
              max={today}
              onChange={(event) => setTo(event.target.value)}
              className="min-h-11 min-w-0 text-base sm:text-sm"
            />
          </div>
        </div>

        {invalidRange ? (
          <p role="alert" className="text-sm text-destructive">
            From date must be on or before To date.
          </p>
        ) : null}

        {entriesQuery.isLoading && open ? (
          <div className="space-y-2" aria-hidden="true">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        ) : entriesQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <span>Could not load entries for this range.</span>
            <button
              type="button"
              onClick={() => void entriesQuery.refetch()}
              className="min-h-11 rounded-lg px-2 font-semibold underline underline-offset-4"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3 text-xs leading-relaxed">
            <p className="font-medium text-foreground">
              {entries.length} {entries.length === 1 ? "entry" : "entries"} ready to export.
            </p>
            {lockedCount > 0 ? (
              <p className="text-[#7A5C0E] dark:text-[#F2C744]">
                {lockedCount} locked {lockedCount === 1 ? "letter" : "letters"} will be
                exported without the body.
              </p>
            ) : (
              <p className="text-muted-foreground">
                Locked letters are always exported without their body.
              </p>
            )}
          </div>
        )}

        {actionError ? (
          <p role="alert" className="text-sm text-destructive">
            {actionError}
          </p>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleMarkdown}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden="true" /> Markdown
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleJson}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden="true" /> JSON
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handlePrint}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#F2C744] px-3 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308] disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden="true" /> Print / PDF
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export interface JournalPrivacyModalsProps {
  userId: string;
  lockScreenOpen: boolean;
  onLockScreenOpenChange: (open: boolean) => void;
  onUnlocked?: () => void;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  exportOpen: boolean;
  onExportOpenChange: (open: boolean) => void;
  onLocked?: () => void;
}

export function JournalPrivacyModals({
  userId,
  lockScreenOpen,
  onLockScreenOpenChange,
  onUnlocked,
  settingsOpen,
  onSettingsOpenChange,
  exportOpen,
  onExportOpenChange,
  onLocked,
}: JournalPrivacyModalsProps) {
  return (
    <>
      <JournalPinUnlockScreen
        userId={userId}
        open={lockScreenOpen}
        onOpenChange={onLockScreenOpenChange}
        onUnlocked={onUnlocked}
      />
      <JournalPrivacySettingsDialog
        userId={userId}
        open={settingsOpen}
        onOpenChange={onSettingsOpenChange}
        onLocked={() => {
          onLocked?.();
          onLockScreenOpenChange(true);
        }}
      />
      <JournalExportDialog
        userId={userId}
        open={exportOpen}
        onOpenChange={onExportOpenChange}
      />
    </>
  );
}

export default JournalEntryViewer;
