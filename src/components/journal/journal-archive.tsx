"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  ChevronRight,
  Loader2,
  Lock,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  JournalArchiveFilters,
  JournalArchiveResult,
  JournalEntryPreview,
  JournalMonthSummary,
} from "@/domain/journal";
import { buildHighlightSegments, deriveJournalTitle } from "@/domain/journal-utils";
import { apiFetch } from "@/lib/api";
import {
  useHardDeleteJournalEntry,
  useRestoreJournalEntry,
} from "@/lib/hooks/use-journal";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";
import { cn } from "@/lib/utils";
import {
  hasActiveJournalFilters,
  HighlightedSnippet,
  toArchiveFilters,
  type JournalFilterState,
} from "./journal-search-filters";
import { WeeklyReviewSourceLabel } from "./journal-source";

const MONTH_SHORT = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const BLUR_CLASS = "blur-[5px] hover:blur-none focus-visible:blur-none transition";

/** Must mirror the query string built by useJournalArchive so caches match. */
function archiveQueryString(filters: JournalArchiveFilters): string {
  const params = new URLSearchParams();
  if (filters.month) params.set("month", filters.month);
  if (filters.date) params.set("date", filters.date);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.feelings?.length) params.set("feelings", filters.feelings.join(","));
  if (filters.tags?.length) params.set("tags", filters.tags.join(","));
  if (filters.influences?.length) params.set("influences", filters.influences.join(","));
  if (filters.starred !== undefined) params.set("starred", filters.starred ? "1" : "0");
  if (filters.includeLocked !== undefined) {
    params.set("includeLocked", filters.includeLocked ? "1" : "0");
  }
  if (filters.trash) params.set("trash", "1");
  if (filters.q) params.set("q", filters.q);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.cursor) params.set("cursor", filters.cursor);
  return params.toString();
}

interface ArchivePagesState {
  items: JournalEntryPreview[];
  totalMatching: number;
  draftCount: number;
  nextCursor: string | null;
  isLoading: boolean;
  isLoadingMore: boolean;
  isError: boolean;
  error: unknown;
  loadMore: () => void;
  refetch: () => void;
}

function useArchivePages(
  userId: string,
  baseFilters: JournalArchiveFilters,
  enabled: boolean,
): ArchivePagesState {
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);

  const results = useQueries({
    queries: cursors.map((cursor) => {
      const filters: JournalArchiveFilters = cursor ? { ...baseFilters, cursor } : baseFilters;
      const qs = archiveQueryString(filters);
      return {
        queryKey: workspaceKeys.journalArchive(userId, qs || "all"),
        queryFn: () =>
          apiFetch<JournalArchiveResult>(
            `/api/workspace/journal/archive${qs ? `?${qs}` : ""}`,
            scopedRequest(userId),
          ),
        networkMode: "always" as const,
        enabled,
      };
    }),
  });

  const items = useMemo(() => {
    const seen = new Set<string>();
    const out: JournalEntryPreview[] = [];
    for (const result of results) {
      const data = result.data;
      if (!data || !Array.isArray(data.items)) continue;
      for (const item of data.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        out.push(item);
      }
    }
    return out;
  }, [results]);

  const dataResults = results
    .map((result) => result.data)
    .filter((data): data is JournalArchiveResult => Boolean(data));
  const firstData = dataResults[0];
  const lastData = dataResults[dataResults.length - 1];
  const firstResult = results[0];
  const isInitialLoading =
    enabled && !firstData && (firstResult?.isPending ?? true);
  const anyFetching = results.some((result) => result.isFetching);
  const isLoadingMore = cursors.length > 1 && anyFetching;
  const nextCursor = lastData?.nextCursor ?? null;

  const loadMore = useCallback(() => {
    if (!nextCursor || anyFetching) return;
    setCursors((current) =>
      current.includes(nextCursor) ? current : [...current, nextCursor],
    );
  }, [nextCursor, anyFetching]);

  const refetch = useCallback(() => {
    for (const result of results) void result.refetch();
  }, [results]);

  return {
    items,
    totalMatching: firstData?.totalMatching ?? items.length,
    draftCount: firstData?.draftCount ?? 0,
    nextCursor,
    isLoading: isInitialLoading,
    isLoadingMore,
    isError: Boolean(firstResult?.isError),
    error: firstResult?.error,
    loadMore,
    refetch,
  };
}

function parseDateParts(dateKey: string): { month: string; day: string; weekday: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  if (!match) return { month: "", day: "", weekday: "" };
  const monthIndex = Number(match[2]) - 1;
  const dayNumber = Number(match[3]);
  const date = new Date(Date.UTC(Number(match[1]), monthIndex, dayNumber));
  return {
    month: MONTH_SHORT[monthIndex] ?? "",
    day: String(dayNumber),
    weekday: WEEKDAY_SHORT[date.getUTCDay()] ?? "",
  };
}

function formatMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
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

function wordLabel(count: number): string {
  return `${count} ${count === 1 ? "word" : "words"}`;
}

function displayTitle(item: JournalEntryPreview): string {
  const explicit = item.title?.trim();
  if (explicit && explicit !== "Untitled entry") return explicit;
  return deriveJournalTitle(null, item.isLocked ? "" : item.preview, item.entryDate);
}

function ArchiveRow({
  item,
  query,
  blurPreviews,
  onSelectEntry,
  trash,
  onRestore,
  onDelete,
  restoring,
}: {
  item: JournalEntryPreview;
  query?: string;
  blurPreviews?: boolean;
  onSelectEntry?: (entryId: string) => void;
  trash?: boolean;
  onRestore?: (item: JournalEntryPreview) => void;
  onDelete?: (item: JournalEntryPreview) => void;
  restoring?: boolean;
}) {
  const parts = parseDateParts(item.entryDate);
  const title = displayTitle(item);
  const segments = useMemo(() => {
    if (item.isLocked) return undefined;
    if (item.highlightSegments?.length) return item.highlightSegments;
    if (query?.trim()) return buildHighlightSegments(item.preview || title, query);
    return undefined;
  }, [item.highlightSegments, item.isLocked, item.preview, query, title]);
  const blurClass = blurPreviews ? BLUR_CLASS : undefined;

  const content = (
    <>
      <span className="flex w-11 shrink-0 flex-col items-center rounded-xl bg-[#F3EFE4] px-1 py-1.5 text-center dark:bg-[#2A2A22]">
        <span className="text-[0.625rem] font-bold tracking-[0.12em] text-[#7A5C0E] dark:text-[#F2C744]">
          {parts.month}
        </span>
        <span className="font-serif text-xl leading-none font-medium">{parts.day}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span
          tabIndex={blurPreviews ? 0 : undefined}
          className={cn(
            "block truncate font-serif text-base leading-snug font-medium",
            blurClass,
          )}
        >
          {title}
        </span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.6875rem] text-muted-foreground">
          <span>
            {item.isStarred ? "★ " : ""}
            {parts.weekday}
          </span>
          {item.isDraft ? (
            <span className="inline-flex items-center rounded-full border border-[#EAD9A8] bg-[#FBF3DE]/70 px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-[0.12em] text-[#7A5C0E] uppercase dark:border-[#F2C744]/30 dark:bg-[#F2C744]/10 dark:text-[#F6D77A]">
              Draft
            </span>
          ) : null}
          {item.isOneLine ? <span>One-line</span> : null}
          <WeeklyReviewSourceLabel entry={item} />
          <span className="ml-auto shrink-0 tabular-nums">{wordLabel(item.wordCount)}</span>
        </span>
        {item.isLocked ? (
          <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            Locked until {formatUnlockDate(item.unlockAt)}
          </span>
        ) : (
          <span
            tabIndex={blurPreviews ? 0 : undefined}
            className={cn(
              "mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground",
              blurClass,
            )}
          >
            <HighlightedSnippet segments={segments} fallback={item.preview} />
          </span>
        )}
        {item.feelings.length > 0 || item.tags.length > 0 ? (
          <span className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
            {item.feelings.map((feeling) => (
              <span
                key={feeling}
                className="inline-flex items-center rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[0.6875rem] font-medium capitalize"
              >
                {capitalize(feeling)}
              </span>
            ))}
            {item.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="text-[0.6875rem] font-medium text-[#7A5C0E] dark:text-[#F2C744]"
              >
                #{tag}
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <li className="min-w-0">
      <div className="flex min-w-0 items-start gap-1 rounded-2xl border border-border/70 bg-card shadow-sm">
        {trash ? (
          <div className="flex min-w-0 flex-1 items-start gap-3 p-3">{content}</div>
        ) : (
          <button
            type="button"
            onClick={() => onSelectEntry?.(item.id)}
            className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {content}
          </button>
        )}
        {trash ? (
          <div className="flex shrink-0 flex-col gap-1 p-1.5">
            <button
              type="button"
              disabled={restoring}
              onClick={() => onRestore?.(item)}
              aria-label={`Restore ${title}`}
              className="inline-flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onDelete?.(item)}
              aria-label={`Permanently delete ${title}`}
              className="inline-flex size-11 items-center justify-center rounded-xl text-destructive transition-colors hover:bg-destructive/10"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ArchiveSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} className="h-24 w-full rounded-2xl" />
      ))}
    </div>
  );
}

function LoadMoreButton({
  loading,
  onClick,
  remaining,
}: {
  loading: boolean;
  onClick: () => void;
  remaining?: number;
}) {
  return (
    <button
      type="button"
      disabled={loading}
      onClick={onClick}
      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
    >
      {loading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
      {loading
        ? "Loading…"
        : typeof remaining === "number" && remaining > 0
          ? `Load more (${remaining} left)`
          : "Load more"}
    </button>
  );
}

function MonthSection({
  userId,
  month,
  expanded,
  onToggle,
  onSelectEntry,
  blurPreviews,
}: {
  userId: string;
  month: JournalMonthSummary;
  expanded: boolean;
  onToggle: (month: string) => void;
  onSelectEntry: (entryId: string) => void;
  blurPreviews?: boolean;
}) {
  const pages = useArchivePages(userId, { month: month.month }, expanded);
  const entryCount = month.entries ?? month.count;
  const feeling = month.dominantFeeling ?? month.topFeeling;
  const summaryParts = [
    formatMonthLabel(month.month),
    `${entryCount} ${entryCount === 1 ? "entry" : "entries"}`,
    feeling ? `mostly ${capitalize(feeling)}` : null,
    month.topTags.length > 0
      ? month.topTags.slice(0, 2).map((tag) => `#${tag}`).join(" ")
      : null,
  ].filter(Boolean);

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => onToggle(month.month)}
        className="flex min-h-12 w-full min-w-0 items-center gap-2 px-3 py-2 text-left outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40"
      >
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            expanded && "rotate-90",
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {summaryParts.join(" · ")}
        </span>
      </button>
      {expanded ? (
        <div className="min-w-0 space-y-2 border-t border-border/70 p-3">
          {pages.isLoading ? (
            <ArchiveSkeleton rows={3} />
          ) : pages.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <span>Could not load entries for this month.</span>
              <button
                type="button"
                onClick={pages.refetch}
                className="min-h-11 rounded-lg px-2 font-semibold underline underline-offset-4"
              >
                Retry
              </button>
            </div>
          ) : pages.items.length === 0 ? (
            <p className="px-1 py-2 text-xs text-muted-foreground">
              No entries in this month.
            </p>
          ) : (
            <>
              <ul className="min-w-0 space-y-2">
                {pages.items.map((item) => (
                  <ArchiveRow
                    key={item.id}
                    item={item}
                    blurPreviews={blurPreviews}
                    onSelectEntry={onSelectEntry}
                  />
                ))}
              </ul>
              {pages.nextCursor ? (
                <LoadMoreButton
                  loading={pages.isLoadingMore}
                  onClick={pages.loadMore}
                  remaining={Math.max(
                    0,
                    pages.totalMatching + pages.draftCount - pages.items.length,
                  )}
                />
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

function FlatArchiveList({
  userId,
  archiveFilters,
  query,
  onSelectEntry,
  blurPreviews,
  trash,
  onRestore,
  onDelete,
  restoringId,
  emptyMessage,
}: {
  userId: string;
  archiveFilters: JournalArchiveFilters;
  query?: string;
  onSelectEntry?: (entryId: string) => void;
  blurPreviews?: boolean;
  trash?: boolean;
  onRestore?: (item: JournalEntryPreview) => void;
  onDelete?: (item: JournalEntryPreview) => void;
  restoringId?: string | null;
  emptyMessage: string;
}) {
  const pages = useArchivePages(userId, archiveFilters, true);

  if (pages.isLoading) return <ArchiveSkeleton rows={4} />;

  if (pages.isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <span>Could not load journal entries.</span>
        <button
          type="button"
          onClick={pages.refetch}
          className="min-h-11 rounded-lg px-2 text-sm font-semibold underline underline-offset-4"
        >
          Retry
        </button>
      </div>
    );
  }

  if (pages.items.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-xs text-muted-foreground tabular-nums">
        {pages.totalMatching} {pages.totalMatching === 1 ? "entry" : "entries"} ·{" "}
        {pages.draftCount} {pages.draftCount === 1 ? "draft" : "drafts"}
      </p>
      <ul className="min-w-0 space-y-2">
        {pages.items.map((item) => (
          <ArchiveRow
            key={item.id}
            item={item}
            query={query}
            blurPreviews={blurPreviews}
            onSelectEntry={onSelectEntry}
            trash={trash}
            onRestore={onRestore}
            onDelete={onDelete}
            restoring={restoringId === item.id}
          />
        ))}
      </ul>
      {pages.nextCursor ? (
        <LoadMoreButton
          loading={pages.isLoadingMore}
          onClick={pages.loadMore}
          remaining={Math.max(0, pages.totalMatching + pages.draftCount - pages.items.length)}
        />
      ) : null}
    </div>
  );
}

function readExpandedMonths(storageKey: string): string[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return null;
  }
}

export interface JournalArchiveProps {
  userId: string;
  months: JournalMonthSummary[];
  filters: JournalFilterState;
  onSelectEntry: (entryId: string) => void;
  blurPreviews?: boolean;
  className?: string;
}

export function JournalArchive({
  userId,
  months,
  filters,
  onSelectEntry,
  blurPreviews,
  className,
}: JournalArchiveProps) {
  const [showTrash, setShowTrash] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<JournalEntryPreview | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const restore = useRestoreJournalEntry(userId);
  const hardDelete = useHardDeleteJournalEntry(userId);

  const sortedMonths = useMemo(
    () => [...months].sort((a, b) => b.month.localeCompare(a.month)),
    [months],
  );
  const storageKey = `ethos-journal-expanded-months:${userId}`;
  const firstMonth = sortedMonths[0]?.month ?? null;
  const storedExpanded = useMemo(() => readExpandedMonths(storageKey), [storageKey]);
  const [expandedOverride, setExpandedOverride] = useState<Set<string> | null>(null);
  const defaultExpanded = useMemo(() => {
    const valid = new Set(sortedMonths.map((month) => month.month));
    if (storedExpanded !== null) {
      const filtered = storedExpanded.filter((month) => valid.has(month));
      if (
        sortedMonths.length === 0 ||
        filtered.length > 0 ||
        storedExpanded.length === 0
      ) {
        return new Set(filtered);
      }
    }
    const first = sortedMonths[0]?.month ?? firstMonth;
    return new Set(first ? [first] : []);
  }, [firstMonth, sortedMonths, storedExpanded]);
  const expandedMonths = expandedOverride ?? defaultExpanded;

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify([...expandedMonths]));
    } catch {
      // Session storage can be unavailable in private mode; expansion still works.
    }
  }, [expandedMonths, storageKey]);

  const toggleMonth = useCallback((month: string) => {
    setExpandedOverride((current) => {
      const next = new Set(current ?? expandedMonths);
      if (next.has(month)) next.delete(month);
      else next.add(month);
      return next;
    });
  }, [expandedMonths]);

  const activeFilters = hasActiveJournalFilters(filters);
  const archiveFilters = useMemo(
    () => toArchiveFilters(filters),
    [filters],
  );
  const flatKey = `${JSON.stringify(archiveFilters)}${showTrash ? ":trash" : ""}`;
  const trashFilters = useMemo<JournalArchiveFilters>(
    () => ({ trash: true }),
    [],
  );

  const handleRestore = useCallback(
    (item: JournalEntryPreview) => {
      restore.mutate(item.id);
    },
    [restore],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await hardDelete.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete entry.");
    }
  }, [deleteTarget, hardDelete]);

  const trashTitle = (item: JournalEntryPreview) => displayTitle(item);

  return (
    <section
      aria-label="Journal archive"
      className={cn("min-w-0 w-full max-w-full space-y-3", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-serif text-xl leading-tight font-medium tracking-tight">
            {showTrash ? "Trash" : "Archive"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {showTrash
              ? "Entries stay in Trash for 30 days before being permanently removed."
              : activeFilters
                ? "Search results from across your journal."
                : "Browse by month."}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={showTrash}
          onClick={() => setShowTrash((value) => !value)}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            showTrash
              ? "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
              : "border-border bg-card text-muted-foreground hover:border-[#E2B72A] hover:text-foreground",
          )}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          {showTrash ? "Back to archive" : "Trash"}
        </button>
      </div>

      {showTrash ? (
        <FlatArchiveList
          key={flatKey}
          userId={userId}
          archiveFilters={trashFilters}
          blurPreviews={blurPreviews}
          trash
          onRestore={handleRestore}
          onDelete={(item) => {
            setDeleteError(null);
            setDeleteTarget(item);
          }}
          restoringId={restore.isPending ? (restore.variables ?? null) : null}
          emptyMessage="Trash is empty."
        />
      ) : activeFilters ? (
        <FlatArchiveList
          key={flatKey}
          userId={userId}
          archiveFilters={archiveFilters}
          query={filters.q}
          onSelectEntry={onSelectEntry}
          blurPreviews={blurPreviews}
          emptyMessage="No entries match these filters."
        />
      ) : sortedMonths.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No journal entries yet. Start writing to fill your archive.
        </p>
      ) : (
        <div className="min-w-0 space-y-2">
          {sortedMonths.map((month) => (
            <MonthSection
              key={`${month.month}:${blurPreviews ? "blur" : "clear"}`}
              userId={userId}
              month={month}
              expanded={expandedMonths.has(month.month)}
              onToggle={toggleMonth}
              onSelectEntry={onSelectEntry}
              blurPreviews={blurPreviews}
            />
          ))}
        </div>
      )}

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
            <DialogTitle>Permanently delete entry?</DialogTitle>
            <DialogDescription>
              “{deleteTarget ? trashTitle(deleteTarget) : ""}” will be permanently deleted.
              This cannot be undone.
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
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={hardDelete.isPending}
              onClick={() => void handleConfirmDelete()}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-destructive px-4 text-sm font-semibold text-white transition-colors hover:bg-destructive/90 disabled:opacity-50"
            >
              {hardDelete.isPending ? "Deleting…" : "Delete permanently"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default JournalArchive;
