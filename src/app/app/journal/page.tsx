"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Ellipsis, Focus, Lock, Mail, Mic, Plus, Search, Trash2 } from "lucide-react";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useWorkspaceNavigation } from "@/components/providers/workspace-navigation";
import {
  JournalComposer,
  JournalComposerSheet,
  type JournalComposerController,
} from "@/components/journal/journal-composer";
import { JournalArchive } from "@/components/journal/journal-archive";
import {
  DesktopSearchFiltersCard,
  MobileSearchFiltersSheet,
  createDefaultJournalFilters,
  hasActiveJournalFilters,
  toArchiveFilters,
  type JournalFilterState,
} from "@/components/journal/journal-search-filters";
import { JournalHeatmap } from "@/components/journal/journal-heatmap";
import { JournalWeeklyMood } from "@/components/journal/journal-weekly-mood";
import {
  JournalEntryViewer,
  JournalExportDialog,
  JournalInsightsCard,
  JournalOnThisDayCard,
  JournalPinUnlockScreen,
  JournalPrivacySettingsDialog,
} from "@/components/journal/journal-panels";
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
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { Switch } from "@/components/ui/switch";
import {
  JOURNAL_FEELINGS,
  JOURNAL_INFLUENCES,
  type JournalArchiveResult,
  type JournalEntry,
  type JournalFeeling,
  type JournalInfluence,
  type JournalLockStatus,
  type JournalSettings,
  type JournalYearSummary,
} from "@/domain/journal";
import { WorkspaceHttpError, errorMessage } from "@/lib/api";
import {
  useDeleteJournalEntry,
  useImportWeeklyJournal,
  useJournal,
  useJournalArchive,
  useJournalLockStatus,
  useJournalSettings,
  useJournalSummary,
  useLockJournal,
  useUpdateJournalSettings,
} from "@/lib/hooks/use-journal";
import { workspaceKeys } from "@/lib/query/query-keys";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { useJournalBrowserExit } from "./use-journal-browser-exit";

/* -------------------------------------------------------------------------- */
/*                                  Helpers                                   */
/* -------------------------------------------------------------------------- */

function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Match the <768px breakpoint; safely false in environments without matchMedia. */
function useIsMobile(): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    const mql = window.matchMedia("(max-width: 47.99rem)");
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  const getSnapshot = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 47.99rem)").matches;
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

function isJournalLockedError(error: unknown): boolean {
  return (
    error instanceof WorkspaceHttpError &&
    (error.status === 423 || error.code === "JOURNAL_LOCKED")
  );
}

function isSummaryShape(value: unknown): value is JournalYearSummary {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.year === "number" &&
    Array.isArray(record.days) &&
    Array.isArray(record.months) &&
    Array.isArray(record.weeklyMood) &&
    Array.isArray(record.availableYears)
  );
}

function isArchiveShape(value: unknown): value is JournalArchiveResult {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record.items) && typeof record.facets === "object" && record.facets !== null;
}

function asLockStatus(value: unknown): JournalLockStatus | null {
  return value && typeof value === "object" && "locked" in value
    ? (value as JournalLockStatus)
    : null;
}

function asSettings(value: unknown): JournalSettings | null {
  return value && typeof value === "object" && "hasPin" in value
    ? (value as JournalSettings)
    : null;
}

function splitList(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatEntryDate(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${dateKey.slice(0, 10)}T12:00:00`));
}

function entryDateParts(dateKey: string): { month: string; day: number } {
  const date = new Date(`${dateKey.slice(0, 10)}T12:00:00`);
  return {
    month: date.toLocaleString(undefined, { month: "short" }).toUpperCase(),
    day: date.getDate(),
  };
}

function journalDayStreak(dates: Iterable<string>): number {
  const set = new Set(dates);
  const cursor = new Date(`${localDate()}T12:00:00`);
  const keyOf = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  if (!set.has(keyOf(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (set.has(keyOf(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

const ACTION_BUTTON =
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const MENU_ITEM_BUTTON =
  "min-h-11 w-full rounded-lg px-3 text-left text-sm hover:bg-muted";
const BLUR_CLASS = "blur-[5px] hover:blur-none focus-visible:blur-none transition";
const BROWSE_PANEL_STYLE: CSSProperties = {
  top: "0",
  bottom: "0",
  left: "auto",
  right: "0",
  width: "min(36rem, 100vw)",
  maxWidth: "100vw",
  height: "100dvh",
  maxHeight: "100dvh",
  transform: "none",
  translate: "none",
  display: "flex",
  flexDirection: "column",
  gap: "0",
  padding: "0",
  borderRadius: "1rem 0 0 1rem",
  overflow: "hidden",
};

/* -------------------------------------------------------------------------- */
/*                             Legacy entry list                              */
/* -------------------------------------------------------------------------- */

function LegacyEntryList({
  entries,
  isLoading,
  isError,
  query,
  tag,
  selectedEntryId,
  blurPreviews,
  onSelect,
  onDelete,
  deleting,
}: {
  entries: JournalEntry[];
  isLoading: boolean;
  isError: boolean;
  query: string;
  tag: string;
  selectedEntryId: string | null;
  blurPreviews: boolean;
  onSelect: (entry: JournalEntry) => void;
  onDelete: (entry: JournalEntry) => void;
  deleting: boolean;
}) {
  if (isLoading) return <RowsSkeleton rows={4} />;
  if (isError) {
    return <p className="text-sm text-destructive">Could not load journal entries.</p>;
  }
  if (entries.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
        {query || tag
          ? "No entries match this filter."
          : "No journal entries yet. Start with the page on the left."}
      </p>
    );
  }
  return (
    <ul className="min-w-0 space-y-2">
      {entries.map((entry) => {
        const isActive = selectedEntryId === entry.id;
        const parts = entryDateParts(entry.entryDate);
        return (
          <li
            key={entry.id}
            className={cn(
              "flex min-w-0 items-start gap-1 rounded-2xl border shadow-sm",
              isActive
                ? "border-[var(--label-accent)]/50 bg-[var(--accent-wash)]"
                : "border-border/70 bg-card",
            )}
          >
            <button
              type="button"
              onClick={() => onSelect(entry)}
              className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span className="flex w-11 shrink-0 flex-col items-center rounded-xl bg-[var(--accent-wash)] px-1 py-1.5 text-center">
                <span className="text-[0.625rem] font-bold tracking-[0.12em] text-[var(--label-accent)]">
                  {parts.month}
                </span>
                <span className="font-serif text-xl leading-none font-medium">{parts.day}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block truncate text-sm font-semibold",
                    blurPreviews && BLUR_CLASS,
                  )}
                >
                  {entry.title || "Untitled entry"}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {formatEntryDate(entry.entryDate)}
                  {entry.feeling ? ` · ${entry.feeling}` : ""}
                </span>
                <span
                  className={cn(
                    "mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground",
                    blurPreviews && BLUR_CLASS,
                  )}
                >
                  {entry.body}
                </span>
                {entry.tags.length ? (
                  <span className="mt-1 block truncate text-xs text-[var(--label-accent)]">
                    {entry.tags.map((tagName) => `#${tagName}`).join(" ")}
                  </span>
                ) : null}
              </span>
            </button>
            <button
              type="button"
              aria-label={`Delete ${entry.title || "entry"}`}
              disabled={deleting}
              onClick={() => onDelete(entry)}
              className="mr-1.5 mt-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* -------------------------------------------------------------------------- */
/*                                   Page                                     */
/* -------------------------------------------------------------------------- */

export default function JournalPage() {
  const userId = useWorkspaceUserId();
  const navigation = useWorkspaceNavigation();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();

  const [filters, setFilters] = useState<JournalFilterState>(() => createDefaultJournalFilters());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [urlReady, setUrlReady] = useState(false);

  const [selectedEntry, setSelectedEntry] = useState<JournalEntry | null>(null);
  const [futureLetterMode, setFutureLetterMode] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [composerDirty, setComposerDirty] = useState(false);
  const [viewerEntryId, setViewerEntryId] = useState<string | null>(null);

  const [mobileView, setMobileView] = useState<"home" | "archive" | "insights">("home");
  const [mobileComposerOpen, setMobileComposerOpen] = useState(false);
  const [mobileComposerOneLine, setMobileComposerOneLine] = useState(false);
  const [mobileComposerVoice, setMobileComposerVoice] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importWeek, setImportWeek] = useState(() => localDate());
  const [importError, setImportError] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [yearExpanded, setYearExpanded] = useState(false);

  const [manualLocked, setManualLocked] = useState(false);
  const [lockScreenOpen, setLockScreenOpen] = useState(false);

  const composerController = useRef<JournalComposerController | null>(null);
  const leavingRef = useRef(false);
  const lastActivityRef = useRef(0);

  /* ------------------------------ URL state ------------------------------ */

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const feelings = splitList(params.get("feelings")).filter((value): value is JournalFeeling =>
      (JOURNAL_FEELINGS as readonly string[]).includes(value),
    );
    const influences = splitList(params.get("influences")).filter(
      (value): value is JournalInfluence =>
        (JOURNAL_INFLUENCES as readonly string[]).includes(value),
    );
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    const date = params.get("date");
    const starred = params.get("starred");
    const month = params.get("month");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrates filter state from the URL once on mount
    setFilters({
      ...createDefaultJournalFilters(),
      q: params.get("q") ?? "",
      feelings,
      tags: splitList(params.get("tags")),
      influences,
      datePreset: from || to || date ? "custom" : "all",
      from: from || date || "",
      to: to || date || "",
      starredOnly: starred === "1" || starred === "true",
      month: month || null,
    });
    setSelectedDate(date);
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const setOrDelete = (key: string, value: string | null) => {
      if (value) params.set(key, value);
      else params.delete(key);
    };
    setOrDelete("q", filters.q.trim() || null);
    setOrDelete("feelings", filters.feelings.length ? filters.feelings.join(",") : null);
    setOrDelete("tags", filters.tags.length ? filters.tags.join(",") : null);
    setOrDelete("influences", filters.influences.length ? filters.influences.join(",") : null);
    setOrDelete("from", filters.datePreset === "custom" ? filters.from || null : null);
    setOrDelete("to", filters.datePreset === "custom" ? filters.to || null : null);
    setOrDelete("starred", filters.starredOnly ? "1" : null);
    setOrDelete("month", filters.month);
    setOrDelete("date", selectedDate);
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);
  }, [filters, selectedDate, urlReady]);

  /* ------------------------------ Queries -------------------------------- */

  const lockStatusQuery = useJournalLockStatus(userId);
  const lockStatus = asLockStatus(lockStatusQuery.data);
  const lockStatusResolved = !lockStatusQuery.isLoading;
  const baseLocked = manualLocked || lockStatus?.locked === true;
  const queriesEnabled = lockStatusResolved && !baseLocked;

  const settingsQuery = useJournalSettings(userId);
  const settings = asSettings(settingsQuery.data);
  const blurPreviews = settings?.blurPreviews ?? false;

  const summaryQuery = useJournalSummary(userId, selectedYear, { enabled: queriesEnabled });
  const summary = isSummaryShape(summaryQuery.data) ? summaryQuery.data : undefined;
  const summarySettled = summaryQuery.isSuccess || summaryQuery.isError;
  const legacyMode = summarySettled && !summary;

  const archiveFilters = useMemo(() => toArchiveFilters(filters), [filters]);
  const archiveQuery = useJournalArchive(userId, archiveFilters, { enabled: queriesEnabled });
  const archiveResult = isArchiveShape(archiveQuery.data) ? archiveQuery.data : null;
  const facets = archiveResult?.facets;

  const journalQuery = useJournal(userId, {
    q: filters.q.trim() || undefined,
    tag: filters.tags[0] || undefined,
    enabled: queriesEnabled,
  });
  const entries = Array.isArray(journalQuery.data?.entries) ? journalQuery.data.entries : [];

  const removeEntry = useDeleteJournalEntry(userId);
  const importWeekly = useImportWeeklyJournal(userId);
  const updateSettings = useUpdateJournalSettings(userId);
  const { mutate: lockNow } = useLockJournal(userId);

  const lockedByError =
    isJournalLockedError(summaryQuery.error) ||
    isJournalLockedError(archiveQuery.error) ||
    isJournalLockedError(journalQuery.error) ||
    isJournalLockedError(settingsQuery.error);
  const lockedGate = baseLocked || lockedByError;

  /* -------------------------- Inactivity auto-lock ----------------------- */

  const autoLockMinutes =
    lockStatus?.lockTimeoutMinutes ?? settings?.lockTimeoutMinutes ?? 5;
  const activePinSession = Boolean(lockStatus?.hasPin && !lockedGate);

  useEffect(() => {
    if (!activePinSession) return;
    let timer: number | undefined;
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(
        () => {
          setManualLocked(true);
          setLockScreenOpen(true);
          lockNow();
        },
        Math.max(1, autoLockMinutes) * 60_000,
      );
    };
    schedule();
    const onActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current < 1000) return;
      lastActivityRef.current = now;
      schedule();
    };
    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "mousemove",
      "touchstart",
      "scroll",
    ];
    for (const name of events) window.addEventListener(name, onActivity, { passive: true });
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, onActivity);
    };
  }, [activePinSession, autoLockMinutes, lockNow]);

  useEffect(() => {
    if (!lockedGate) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the server lock screen as soon as the journal is locked
    setLockScreenOpen(true);
  }, [lockedGate]);

  /* ---------------------------- Leave guards ----------------------------- */

  const isLeaving = useCallback(() => leavingRef.current, []);

  const handleComposerDirtyChange = useCallback((next: boolean) => {
    setComposerDirty(next);
    if (next) leavingRef.current = false;
  }, []);

  const requestExit = useCallback((proceed: () => void) => {
    const controller = composerController.current;
    if (!controller) {
      leavingRef.current = true;
      proceed();
      return;
    }
    controller.requestChange(() => {
      leavingRef.current = true;
      proceed();
    });
  }, []);

  useJournalBrowserExit(composerDirty, isLeaving, requestExit);

  useLayoutEffect(() => {
    if (!composerDirty || !navigation) return;
    return navigation.register((proceed) => requestExit(proceed));
  }, [composerDirty, navigation, requestExit]);

  /* ------------------------------ Actions -------------------------------- */

  const changeEntry = useCallback((next: JournalEntry | null) => {
    const apply = () => {
      setSelectedEntry(next);
      setFutureLetterMode(false);
    };
    const controller = composerController.current;
    if (controller) controller.requestChange(apply);
    else apply();
  }, []);

  const startNewEntry = useCallback(() => {
    changeEntry(null);
  }, [changeEntry]);

  const handleComposerClose = useCallback(() => {
    setSelectedEntry(null);
    setFutureLetterMode(false);
  }, []);

  const handleComposerSaved = useCallback((saved: JournalEntry) => {
    setSelectedEntry(saved);
  }, []);

  const handleFocusModeChange = useCallback((next: boolean) => {
    setFocusMode(next);
  }, []);

  const handleJournalLocked = useCallback(() => {
    setManualLocked(true);
    setLockScreenOpen(true);
  }, []);

  const openFutureLetter = useCallback(() => {
    const apply = () => {
      setSelectedEntry(null);
      setFutureLetterMode(true);
      if (isMobile) setMobileComposerOpen(true);
    };
    if (isMobile) {
      apply();
      return;
    }
    const controller = composerController.current;
    if (controller) controller.requestChange(apply);
    else apply();
  }, [isMobile]);

  const openMobileComposer = useCallback((entry: JournalEntry | null) => {
    setSelectedEntry(entry);
    setFutureLetterMode(false);
    setMobileComposerOneLine(false);
    setMobileComposerVoice(false);
    setMobileComposerOpen(true);
  }, []);

  const openMobileOneLine = useCallback(() => {
    setSelectedEntry(null);
    setFutureLetterMode(false);
    setMobileComposerOneLine(true);
    setMobileComposerVoice(false);
    setMobileComposerOpen(true);
  }, []);

  const openMobileVoice = useCallback(() => {
    setSelectedEntry(null);
    setFutureLetterMode(false);
    setMobileComposerOneLine(false);
    setMobileComposerVoice(true);
    setMobileComposerOpen(true);
  }, []);

  const handleViewerEdit = useCallback(
    (entry: JournalEntry) => {
      setViewerEntryId(null);
      if (isMobile) {
        setSelectedEntry(entry);
        setFutureLetterMode(false);
        setMobileComposerOpen(true);
        return;
      }
      changeEntry(entry);
    },
    [changeEntry, isMobile],
  );

  const handleSelectDate = useCallback(
    (date: string) => {
      setSelectedDate(date);
      setFilters((previous) => ({
        ...previous,
        month: null,
        datePreset: "custom",
        from: date,
        to: date,
      }));
      if (isMobile) setMobileView("archive");
    },
    [isMobile],
  );

  const handleSelectMonth = useCallback(
    (month: string) => {
      setSelectedDate(null);
      setFilters((previous) => ({ ...previous, month }));
      if (isMobile) setMobileView("archive");
    },
    [isMobile],
  );

  const handleToggleBlur = useCallback(() => {
    updateSettings.mutate({ blurPreviews: !blurPreviews });
  }, [blurPreviews, updateSettings]);

  const handleLockNow = useCallback(() => {
    if (!lockStatus?.hasPin) {
      setSettingsOpen(true);
      return;
    }
    setManualLocked(true);
    setLockScreenOpen(true);
    setViewerEntryId(null);
    setMobileComposerOpen(false);
    lockNow();
  }, [lockNow, lockStatus?.hasPin]);

  const handleUnlocked = useCallback(() => {
    setManualLocked(false);
    setLockScreenOpen(false);
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
  }, [queryClient, userId]);

  const handleImport = useCallback(() => {
    setImportError(null);
    importWeekly.mutate(importWeek, {
      onSuccess: () => {
        setImportOpen(false);
      },
      onError: (error) => {
        setImportError(errorMessage(error));
      },
    });
  }, [importWeek, importWeekly]);

  const handleDeleteLegacy = useCallback(
    (entry: JournalEntry) => {
      if (!window.confirm("Delete this journal entry?")) return;
      removeEntry.mutate(entry.id, {
        onSuccess: () => {
          if (selectedEntry?.id === entry.id) setSelectedEntry(null);
        },
      });
    },
    [removeEntry, selectedEntry?.id],
  );

  /* ------------------------------ Lock gate ------------------------------ */

  if (!lockStatusResolved) {
    return (
      <div className={cn("space-y-6", styles.page)} aria-busy="true">
        <GrowSectionNav />
        <RowsSkeleton rows={5} />
      </div>
    );
  }

  if (lockedGate) {
    return (
      <div className={cn("space-y-6", styles.page)}>
        <GrowSectionNav />
        <div className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-center justify-center gap-3 rounded-2xl border border-border/70 bg-card p-6 text-center shadow-sm">
          <Lock className="size-6 text-[#7A5C0E] dark:text-[#F2C744]" aria-hidden="true" />
          <h1 className="font-serif text-2xl font-medium">Journal locked</h1>
          <p className="text-sm text-muted-foreground">
            Enter your PIN to unlock this private journal.
          </p>
          <button
            type="button"
            onClick={() => setLockScreenOpen(true)}
            className="min-h-11 rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308]"
          >
            Unlock journal
          </button>
        </div>
        <JournalPinUnlockScreen
          userId={userId}
          open={lockScreenOpen}
          onOpenChange={setLockScreenOpen}
          onUnlocked={handleUnlocked}
        />
      </div>
    );
  }

  /* ----------------------------- Shared modal ---------------------------- */

  const sharedDialogs = (
    <>
      <JournalEntryViewer
        userId={userId}
        entryId={viewerEntryId}
        open={viewerEntryId !== null}
        onOpenChange={(open) => {
          if (!open) setViewerEntryId(null);
        }}
        onEdit={handleViewerEdit}
        onDeleted={(deletedId) => {
          if (selectedEntry?.id === deletedId) setSelectedEntry(null);
        }}
        mode={isMobile ? "mobile" : "desktop"}
      />
      {isMobile ? (
        <>
          <JournalComposerSheet
            userId={userId}
            open={mobileComposerOpen}
            onOpenChange={(open) => {
              setMobileComposerOpen(open);
              if (!open) {
                setSelectedEntry(null);
                setFutureLetterMode(false);
                setMobileComposerOneLine(false);
                setMobileComposerVoice(false);
              }
            }}
            entry={selectedEntry}
            initialDate={localDate()}
            initialOneLine={mobileComposerOneLine}
            initialVoice={mobileComposerVoice}
            initialLock={futureLetterMode}
            onSaved={(saved) => {
              setSelectedEntry(saved);
              setMobileComposerOpen(false);
              setMobileComposerOneLine(false);
              setMobileComposerVoice(false);
            }}
            onJournalLocked={handleJournalLocked}
          />
          <MobileSearchFiltersSheet
            userId={userId}
            open={mobileFiltersOpen}
            onOpenChange={setMobileFiltersOpen}
            filters={filters}
            onChange={setFilters}
            facets={facets}
            totalMatching={archiveResult?.totalMatching ?? entries.length}
            onShowResults={() => setMobileView("archive")}
          />
        </>
      ) : null}
      <JournalPrivacySettingsDialog
        userId={userId}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onLocked={handleJournalLocked}
      />
      <JournalExportDialog userId={userId} open={exportOpen} onOpenChange={setExportOpen} />
      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          setImportOpen(open);
          if (!open) setImportError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import from weekly review</DialogTitle>
            <DialogDescription>
              Creates a private entry from an existing weekly reflection. Explicit, no auto-sync.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="import-week" className="text-xs">
              Week date
            </Label>
            <Input
              id="import-week"
              type="date"
              value={importWeek}
              onChange={(event) => setImportWeek(event.target.value)}
              className="min-h-11"
            />
          </div>
          {importError ? (
            <p role="alert" className="text-sm text-destructive">
              {importError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={importWeekly.isPending}
              className="min-h-11 rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] hover:bg-[#EAB308] disabled:opacity-50"
            >
              {importWeekly.isPending ? "Importing…" : "Import"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  /* --------------------------- Mobile layout ----------------------------- */

  if (isMobile) {
    const mobileStreak = summary?.currentStreak ?? journalDayStreak(entries.map((entry) => entry.entryDate));
    const mobileLongest = summary?.longestStreak ?? mobileStreak;
    const mobileFreezes = summary?.freezesRemaining ?? 0;
    return (
      <div className={cn("grid min-w-0 w-full max-w-full gap-4", styles.page)}>
        <GrowSectionNav />
        <header className="flex min-w-0 items-center justify-between gap-3">
          <h1 className="font-serif text-[1.875rem] leading-tight font-medium tracking-tight">Journal</h1>
          <button
            type="button"
            onClick={() => openMobileComposer(null)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18]"
          >
            <Plus className="size-4" aria-hidden="true" /> New entry
          </button>
        </header>
        <nav
          aria-label="Journal views"
          className="grid grid-cols-3 gap-1 rounded-full border border-border/70 bg-card p-1"
        >
          {(["home", "archive", "insights"] as const).map((view) => (
            <button
              key={view}
              type="button"
              aria-pressed={mobileView === view}
              onClick={() => setMobileView(view)}
              className={cn(
                "min-h-11 rounded-full px-3 text-xs font-semibold capitalize transition-colors",
                mobileView === view
                  ? "bg-[#F2C744] text-[#1C1B18]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {view}
            </button>
          ))}
        </nav>

        {mobileView === "home" ? (
          <div className="grid min-w-0 gap-4">
            <section
              aria-label="Streak and write"
              className="grid min-w-0 gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
            >
              <div className="min-w-0">
                <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  Current streak
                </p>
                <p className="font-serif leading-none font-medium">
                  <span className="text-4xl text-[#E2B72A] dark:text-[#F2C744]">
                    {mobileStreak}
                  </span>{" "}
                  <span className="text-base font-normal text-muted-foreground">day streak</span>
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Longest {mobileLongest} · {mobileFreezes} freezes left
                </p>
              </div>
              <button
                type="button"
                onClick={() => openMobileComposer(null)}
                className="min-h-12 w-full rounded-xl bg-[#F2C744] text-[#1C1B18] font-semibold transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                Write today&apos;s entry
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={openMobileOneLine}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  One line
                </button>
                <button
                  type="button"
                  onClick={openMobileVoice}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Mic className="size-4" aria-hidden="true" />
                  Voice
                </button>
              </div>
            </section>
            {summary ? (
              <>
                <JournalHeatmap
                  summary={summary}
                  selectedYear={selectedYear}
                  onYearChange={setSelectedYear}
                  onSelectDate={handleSelectDate}
                  onSelectMonth={handleSelectMonth}
                  mode="mobile"
                />
                <JournalWeeklyMood bars={summary.weeklyMood} count={16} compact />
                <JournalOnThisDayCard
                  userId={userId}
                  preview={summary.onThisDay}
                  onOpenEntry={(entryId) => setViewerEntryId(entryId)}
                  blurPreviews={blurPreviews}
                />
              </>
            ) : legacyMode ? (
              <LegacyEntryList
                entries={entries}
                isLoading={journalQuery.isLoading}
                isError={journalQuery.isError}
                query={filters.q}
                tag={filters.tags[0] ?? ""}
                selectedEntryId={selectedEntry?.id ?? null}
                blurPreviews={blurPreviews}
                onSelect={(entry) => openMobileComposer(entry)}
                onDelete={handleDeleteLegacy}
                deleting={removeEntry.isPending}
              />
            ) : (
              <RowsSkeleton rows={4} />
            )}
          </div>
        ) : null}

        {mobileView === "archive" ? (
          <div className="grid min-w-0 gap-3">
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Search journal"
                placeholder="Search entries"
                value={filters.q}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, q: event.target.value }))
                }
                className="min-h-11 min-w-0 pl-9 text-base"
              />
            </div>
            <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Feeling filters">
              {JOURNAL_FEELINGS.map((feeling) => {
                const selected = filters.feelings.includes(feeling);
                return (
                  <button
                    key={feeling}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setFilters((previous) => ({
                        ...previous,
                        feelings: selected
                          ? previous.feelings.filter((item) => item !== feeling)
                          : [...previous.feelings, feeling],
                      }))
                    }
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center rounded-full border px-3 text-xs font-medium capitalize transition-colors",
                      selected
                        ? "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
                        : "border-border bg-card text-muted-foreground",
                    )}
                  >
                    {feeling}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className={cn(
                "inline-flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-sm font-medium",
                hasActiveJournalFilters(filters) && "border-[#E2B72A]",
              )}
            >
              Filters and date range
              {hasActiveJournalFilters(filters) ? (
                <span className="size-2 rounded-full bg-[#E2B72A]" aria-hidden="true" />
              ) : null}
            </button>
            {summary ? (
              <JournalArchive
                userId={userId}
                months={summary.months}
                filters={filters}
                onSelectEntry={(entryId) => setViewerEntryId(entryId)}
                blurPreviews={blurPreviews}
              />
            ) : legacyMode ? (
              <LegacyEntryList
                entries={entries}
                isLoading={journalQuery.isLoading}
                isError={journalQuery.isError}
                query={filters.q}
                tag={filters.tags[0] ?? ""}
                selectedEntryId={selectedEntry?.id ?? null}
                blurPreviews={blurPreviews}
                onSelect={(entry) => openMobileComposer(entry)}
                onDelete={handleDeleteLegacy}
                deleting={removeEntry.isPending}
              />
            ) : (
              <RowsSkeleton rows={4} />
            )}
          </div>
        ) : null}

        {mobileView === "insights" ? (
          <div className="grid min-w-0 gap-4">
            <JournalInsightsCard userId={userId} />
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={openFutureLetter}
                className="flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl border border-border/70 bg-card p-4 text-left text-sm font-medium shadow-sm"
              >
                <Mail className="size-5 text-[#7A5C0E] dark:text-[#F2C744]" aria-hidden="true" />
                Letters to future self
              </button>
              <button
                type="button"
                onClick={() => setExportOpen(true)}
                className="flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl border border-border/70 bg-card p-4 text-left text-sm font-medium shadow-sm"
              >
                <Download className="size-5 text-[#7A5C0E] dark:text-[#F2C744]" aria-hidden="true" />
                Export
              </button>
              <button
                type="button"
                onClick={handleLockNow}
                className="flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl border border-border/70 bg-card p-4 text-left text-sm font-medium shadow-sm"
              >
                <Lock className="size-5 text-[#7A5C0E] dark:text-[#F2C744]" aria-hidden="true" />
                Lock with PIN
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl border border-border/70 bg-card p-4 text-left text-sm font-medium shadow-sm"
              >
                <Plus className="size-5 text-[#7A5C0E] dark:text-[#F2C744]" aria-hidden="true" />
                Import from weekly review
              </button>
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card px-4 py-2 shadow-sm">
              <span className="text-sm font-medium">Blur previews</span>
              <Switch
                checked={blurPreviews}
                onCheckedChange={handleToggleBlur}
                aria-label="Blur previews"
              />
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-medium hover:bg-muted"
            >
              Privacy &amp; PIN settings
            </button>
          </div>
        ) : null}

        {sharedDialogs}
      </div>
    );
  }

  /* --------------------------- Desktop layout ---------------------------- */

  return (
    <div className={cn("min-w-0 w-full max-w-full space-y-6", styles.page)}>
      <GrowSectionNav />

      <header className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-[var(--label-accent)] uppercase">
            Grow
          </p>
          <h1 className="font-serif text-[2.25rem] leading-tight font-medium tracking-tight">
            Journal
          </h1>
          <p className="text-sm text-muted-foreground">
            A private place to think. Nothing here is shared.
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => setBrowseOpen(true)} className={ACTION_BUTTON}>
            <Search className="size-3.5" aria-hidden="true" />
            Browse entries
          </button>
          <button
            type="button"
            onClick={startNewEntry}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
          >
            <Plus className="size-4" aria-hidden="true" />
            New entry
          </button>
          <div className="relative">
            <button
              type="button"
              aria-label="More journal actions"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((open) => !open)}
              className="inline-flex size-11 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </button>
            {moreMenuOpen ? (
              <div
                role="menu"
                aria-label="More journal actions"
                className="absolute right-0 z-30 mt-1 grid w-60 gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg"
              >
                <button
                  type="button"
                  aria-pressed={focusMode}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    composerController.current?.toggleFocusMode();
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Focus className="size-3.5" aria-hidden="true" />
                    Focus mode
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    openFutureLetter();
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="size-3.5" aria-hidden="true" />
                    Letters to future self
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setExportOpen(true);
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Download className="size-3.5" aria-hidden="true" />
                    Export
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleLockNow();
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="size-3.5" aria-hidden="true" />
                    Lock with PIN
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={blurPreviews}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleToggleBlur();
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  Blur previews
                </button>
                <div aria-hidden="true" className="my-1 border-t border-border/70" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  PIN &amp; privacy settings
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setImportOpen(true);
                  }}
                  className={MENU_ITEM_BUTTON}
                >
                  Import from weekly review
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {summary ? (
        <>
          <section
            aria-label="Year summary"
            className="min-w-0 w-full max-w-full rounded-2xl border border-border/70 bg-card px-4 py-3 shadow-sm sm:px-5"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-sm text-muted-foreground">
                {summary.year} · {summary.totalEntries}{" "}
                {summary.totalEntries === 1 ? "entry" : "entries"} · Current streak{" "}
                {summary.currentStreak} {summary.currentStreak === 1 ? "day" : "days"} · Longest{" "}
                {summary.longestStreak} · {summary.freezesRemaining}{" "}
                {summary.freezesRemaining === 1 ? "freeze" : "freezes"} left
              </p>
              <button
                type="button"
                aria-expanded={yearExpanded}
                aria-controls="journal-year-heatmap"
                onClick={() => setYearExpanded((open) => !open)}
                className={ACTION_BUTTON}
              >
                {yearExpanded ? "Hide year ▴" : "Show year ▾"}
              </button>
            </div>
            {!yearExpanded && summary.recentFreezeNotice ? (
              <p className="mt-2 rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 px-3 py-2 text-xs leading-relaxed text-[#7A5C0E] dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10 dark:text-[#F2C744]">
                {summary.recentFreezeNotice}
              </p>
            ) : null}
          </section>
          {yearExpanded ? (
            <div id="journal-year-heatmap" className="min-w-0">
              <JournalHeatmap
                summary={summary}
                selectedYear={selectedYear}
                onYearChange={setSelectedYear}
                onSelectDate={handleSelectDate}
                onSelectMonth={handleSelectMonth}
                mode="desktop"
              />
            </div>
          ) : null}
        </>
      ) : null}

      <div className="mx-auto w-full min-w-0 max-w-[720px]">
        <JournalComposer
          userId={userId}
          entry={selectedEntry}
          initialDate={localDate()}
          initialLock={futureLetterMode}
          controllerRef={composerController}
          onSaved={handleComposerSaved}
          onClose={handleComposerClose}
          onDirtyChange={handleComposerDirtyChange}
          onFocusModeChange={handleFocusModeChange}
          onJournalLocked={handleJournalLocked}
          variant="card"
        />
      </div>

      <Dialog open={browseOpen} onOpenChange={setBrowseOpen}>
        <DialogContent
          className="fixed z-50 bg-card text-sm/relaxed text-card-foreground shadow-2xl"
          style={BROWSE_PANEL_STYLE}
        >
          <div className="shrink-0 px-4 pt-5 pr-14 pb-3 sm:px-5">
            <DialogHeader>
              <DialogTitle>Browse entries</DialogTitle>
              <DialogDescription className="sr-only">
                Search, filter and browse your journal entries.
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-5">
            <DesktopSearchFiltersCard
              filters={filters}
              onChange={setFilters}
              facets={facets}
              totalMatching={archiveResult?.totalMatching}
            />
            {summary ? (
              <>
                <JournalOnThisDayCard
                  userId={userId}
                  preview={summary.onThisDay}
                  onOpenEntry={(entryId) => {
                    setBrowseOpen(false);
                    setViewerEntryId(entryId);
                  }}
                  blurPreviews={blurPreviews}
                />
                <JournalWeeklyMood bars={summary.weeklyMood} count={24} />
                <JournalInsightsCard userId={userId} />
                <JournalArchive
                  userId={userId}
                  months={summary.months}
                  filters={filters}
                  onSelectEntry={(entryId) => {
                    setBrowseOpen(false);
                    setViewerEntryId(entryId);
                  }}
                  blurPreviews={blurPreviews}
                />
              </>
            ) : legacyMode ? (
              <LegacyEntryList
                entries={entries}
                isLoading={journalQuery.isLoading}
                isError={journalQuery.isError}
                query={filters.q}
                tag={filters.tags[0] ?? ""}
                selectedEntryId={selectedEntry?.id ?? null}
                blurPreviews={blurPreviews}
                onSelect={(entry) => {
                  setBrowseOpen(false);
                  changeEntry(entry);
                }}
                onDelete={handleDeleteLegacy}
                deleting={removeEntry.isPending}
              />
            ) : (
              <RowsSkeleton rows={4} />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {sharedDialogs}
    </div>
  );
}
