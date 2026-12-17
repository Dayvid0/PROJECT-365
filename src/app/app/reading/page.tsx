"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, ChevronDown, ImagePlus, MoreHorizontal, Plus, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HeaderSkeleton, RowsSkeleton } from "@/components/ui/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import styles from "@/components/dashboard/dashboard-new-concept.module.css";
import bookStyles from "./reading-3d.module.css";
import pageStyles from "./reading-page.module.css";
import { formatPercent } from "@/domain/calculations";
import { cn } from "@/lib/utils";
import { addDays as addDaysToDate, format } from "date-fns";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useCreateReadingBook, useCreateReadingNote, useDeleteReadingBook, useDeleteReadingSession, useReadingBooks, useUpdateReadingBook, useUpsertReadingSession } from "@/lib/hooks/use-reading";
import type { ReadingCompletionRule } from "@/domain/types";
import { useHabits } from "@/lib/hooks/use-workspace";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PdfReader, type ReaderCloseSummary, type ReaderProgressDelta } from "@/components/reading/pdf-reader";
import { MobileBottomSheet, ReaderCloseSheet } from "@/components/reading/mobile-reader-sheets";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { deleteBookFile, getBookFile, hasBookFile, putBookCover, putBookFile } from "@/lib/reading/pdf-store";
import { downloadBookPdf, uploadBookCoverToSync, uploadBookPdfToSync } from "@/lib/reading/pdf-sync";
import { BookArt, ensureBookCover, notifyCoverUpdated, renderPdfCover, type PdfPageLike } from "@/lib/reading/book-cover";
import { errorMessage } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ReadingSession {
  id: string;
  date: string;
  startPage: number;
  endPage: number;
  pagesRead: number;
  minutes: number;
  note: string | null;
}

interface ReadingNote {
  id: string;
  date: string;
  page: number | null;
  body: string;
}

interface LinkedCheckIn {
  habitId: string;
  date: string;
  status: number;
  pagesRead: number;
  minutes: number;
  rule: CompletionRule;
}

type CompletionRule = ReadingCompletionRule;

/** One linked check-in per habit and date, matching the shared completion contract. */
function linkKey(habitId: string, date: string): string {
  return `${habitId}:${date}`;
}

/**
 * Per-PDF size cap for on-device storage (owner, 2026-12-12: raised from
 * 50 MB after a 73 MB textbook was rejected). There's no count cap — books
 * live in this browser's IndexedDB, so the practical limit is the device's
 * storage quota.
 */
const MAX_PDF_BYTES = 100 * 1024 * 1024;
const MAX_PDF_LABEL = "100 MB";

/** Definitive failure reasons for PDF attach/create (owner, 2026-12-12). */
function pdfFailureReason(error: unknown, stage: "read" | "save"): string {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (name === "QuotaExceededError" || /quota/i.test(message)) {
    return "Not enough storage on this device for this PDF. Free up space, remove a book's PDF, or use a smaller file.";
  }
  if (name === "PasswordException" || /password/i.test(message)) {
    return "This PDF is password-protected. Remove the password and try again.";
  }
  if (name === "InvalidPDFException" || /invalid pdf|no pdf header|missing pdf/i.test(message)) {
    return "This file isn't a readable PDF — it may be corrupted or incomplete.";
  }
  const friendly = errorMessage(error);
  return stage === "read"
    ? `Could not read that PDF: ${friendly}`
    : `Could not save the PDF on this device: ${friendly}`;
}

async function hasPdfHeader(file: File): Promise<boolean> {
  try {
    return (await file.slice(0, 5).text()).startsWith("%PDF-");
  } catch {
    return true; // Unreadable header: let the parser produce the real error.
  }
}

const RULE_PRESETS: Array<{ value: CompletionRule; label: string }> = [
  { value: "page-1", label: "1 page" },
  { value: "page-10", label: "10 pages" },
  { value: "minutes-15", label: "15 min" },
];

/** Small preset chips plus a custom amount/unit control for the daily rule. Remount (key) when the book/rule changes to resync local input state. */
function CompletionRuleControls({
  rule,
  disabled,
  onChange,
}: {
  rule: CompletionRule;
  disabled?: boolean;
  onChange: (rule: CompletionRule) => void;
}) {
  const parsed = parseRule(rule);
  const [amountText, setAmountText] = useState(String(parsed.amount));
  const [kind, setKind] = useState<"pages" | "minutes">(parsed.kind);

  const commitCustom = () => {
    const raw = Number.parseInt(amountText, 10);
    if (!Number.isFinite(raw) || raw < 1) {
      setAmountText(String(parsed.amount));
      return;
    }
    const amount = Math.min(raw, kind === "minutes" ? 1440 : 100000);
    setAmountText(String(amount));
    onChange(kind === "minutes" ? `minutes-${amount}` : `page-${amount}`);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {RULE_PRESETS.map((preset) => (
          <Button
            key={preset.value}
            size="xs"
            variant={rule === preset.value ? "default" : "outline"}
            disabled={disabled}
            onClick={() => onChange(preset.value)}
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          className="h-8 w-20 text-xs"
          inputMode="numeric"
          type="number"
          min={1}
          value={amountText}
          disabled={disabled}
          onChange={(event) => setAmountText(event.target.value)}
          onBlur={commitCustom}
          onKeyDown={(event) => {
            if (event.key === "Enter") commitCustom();
          }}
          aria-label="Custom completion rule amount"
        />
        <Select
          value={kind}
          disabled={disabled}
          onValueChange={(value) => {
            const nextKind = value === "minutes" ? "minutes" : "pages";
            setKind(nextKind);
            const raw = Number.parseInt(amountText, 10);
            const amount = Number.isFinite(raw) && raw >= 1 ? Math.min(raw, nextKind === "minutes" ? 1440 : 100000) : parsed.amount;
            onChange(nextKind === "minutes" ? `minutes-${amount}` : `page-${amount}`);
          }}
        >
          <SelectTrigger size="sm" className="w-36 text-xs" aria-label="Completion rule unit">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pages">pages / day</SelectItem>
            <SelectItem value="minutes">minutes / day</SelectItem>
          </SelectContent>
        </Select>
        <Button size="xs" variant="outline" disabled={disabled} onClick={commitCustom}>
          Set
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Custom: type an amount, pick pages or minutes, then press Enter or Set. Currently: {ruleLabel(rule)}.
      </p>
    </div>
  );
}

/** Compact shelf-rail row: mini 3D book (cover + spine) beside title/progress. */
function ShelfRow({
  bookId,
  coverImageUrl,
  coverUploadedAt,
  title,
  author,
  selected,
  pagesLabel,
  percent,
  onSelect,
}: {
  bookId: string;
  coverImageUrl?: string | null;
  coverUploadedAt?: string | null;
  title: string;
  author: string;
  selected: boolean;
  pagesLabel: string;
  percent: number;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      data-selected={selected}
      className={cn(
        bookStyles.bookCard,
        "flex w-full items-center gap-3 rounded-lg border border-border bg-card p-2.5 pr-3 transition-colors",
        selected && "border-primary bg-primary/5",
      )}
    >
      <span
        className={cn(bookStyles.book3d, "block w-11 shrink-0")}
        style={{ "--depth": "10px" } as React.CSSProperties}
        aria-hidden="true"
      >
        <span className={bookStyles.spine} />
        <span className={bookStyles.pages} />
        <span className={cn(bookStyles.front, "block aspect-[3/4]")}>
          <BookArt bookId={bookId} coverImageUrl={coverImageUrl} coverUploadedAt={coverUploadedAt} title={title} author={author} />
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{author}</span>
        {selected ? (
          <span className={cn(styles.barTrack, "mt-1.5 block")} aria-hidden="true">
            <span className={styles.barFill} style={{ width: `${Math.round(Math.min(1, percent) * 100)}%` }} />
          </span>
        ) : null}
        <span className="sr-only">{pagesLabel}</span>
      </span>
      <span
        className={cn(
          "shrink-0 text-xs",
          percent > 0 ? "font-bold text-[var(--label-accent)] tabular-nums" : "text-muted-foreground",
        )}
      >
        {percent > 0 ? formatPercent(percent) : "Not started"}
      </span>
    </button>
  );
}

function localDayKey(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function parseRule(rule: CompletionRule): { kind: "pages" | "minutes"; amount: number } {
  const [prefix, raw] = rule.split("-");
  const amount = Number.parseInt(raw ?? "", 10);
  if (prefix === "minutes") {
    return { kind: "minutes", amount: Number.isFinite(amount) && amount >= 1 ? amount : 15 };
  }
  return { kind: "pages", amount: Number.isFinite(amount) && amount >= 1 ? amount : 10 };
}

function ruleLabel(rule: CompletionRule): string {
  const { kind, amount } = parseRule(rule);
  if (kind === "minutes") return `${amount} min`;
  return amount === 1 ? "1 page" : `${amount} pages`;
}

function ruleMet(rule: CompletionRule, pagesRead: number, minutes: number): boolean {
  const { kind, amount } = parseRule(rule);
  return kind === "minutes" ? minutes >= amount : pagesRead >= amount;
}

function formatTimer(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

interface ReadingState {
  sessions: ReadingSession[];
  notes: ReadingNote[];
  currentPage: number;
  linkedCheckIns: Record<string, LinkedCheckIn>;
  completionRule: CompletionRule;
}

const EMPTY_READING_STATE: ReadingState = {
  sessions: [],
  notes: [],
  currentPage: 0,
  linkedCheckIns: {},
  completionRule: "page-10",
};

// Stable no-op subscription for mount detection: server and hydration render
// false, then the client renders true, so locally saved state never causes a
// hydration mismatch.
const subscribeNoop = () => () => {};

export default function ReadingHubPreviewPage() {
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [newBookTitle, setNewBookTitle] = useState("");
  const [newBookAuthor, setNewBookAuthor] = useState("");
  const [newBookPages, setNewBookPages] = useState("300");
  const [newBookCurrent, setNewBookCurrent] = useState("0");
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const userId = useWorkspaceUserId();
  const booksQuery = useReadingBooks(userId);
  const createBook = useCreateReadingBook(userId);
  const upsertSession = useUpsertReadingSession(userId);
  const updateBook = useUpdateReadingBook(userId);
  const deleteSession = useDeleteReadingSession(userId);
  const deleteBook = useDeleteReadingBook(userId);
  const createNote = useCreateReadingNote(userId);
  const { habits } = useHabits(userId);
  const habitOptions = [...habits].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const [newBookHabitId, setNewBookHabitId] = useState("none");
  const accountBooks = booksQuery.data?.books ?? [];
  // Only fall back to the first book when nothing is selected, or when a
  // selected id has settled as missing (deleted elsewhere). If a specific
  // book was just created but the refetch has not landed yet, showing the
  // first (wrong) book leaks its page/progress into the new book's reader.
  const selectedMissing =
    Boolean(selectedBookId) &&
    !accountBooks.some((candidate) => candidate.id === selectedBookId) &&
    !booksQuery.isPending &&
    !booksQuery.isFetching;
  const accountBook =
    accountBooks.find((candidate) => candidate.id === selectedBookId) ??
    (!selectedBookId || selectedMissing ? accountBooks[0] ?? null : null);
  const book = accountBook
    ? {
        id: accountBook.id,
        habitId: accountBook.habitId ?? "",
        title: accountBook.title,
        author: accountBook.author,
        totalPages: accountBook.totalPages,
        coverImageUrl: accountBook.coverImageUrl ?? null,
        startPage: 0,
        sessions: accountBook.sessions.map((session) => ({
          id: session.id,
          date: session.date,
          startPage: session.startPage,
          endPage: session.endPage,
          pagesRead: session.pagesRead,
          minutes: session.minutes,
          note: session.note,
        })),
        notes: accountBook.notes.map((note) => ({
          id: note.id,
          date: note.date,
          page: note.page,
          body: note.body,
        })),
      }
    : null;

  const [reading, setReading] = useState<ReadingState>(EMPTY_READING_STATE);
  const { sessions, notes, currentPage, linkedCheckIns, completionRule } = reading;
  const [pageInput, setPageInput] = useState(() => String(reading.currentPage));
  const [minutesInput, setMinutesInput] = useState("");
  const [sessionNote, setSessionNote] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [notePage, setNotePage] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [shelfQuery, setShelfQuery] = useState("");
  const [bookTilt, setBookTilt] = useState({ x: 1, y: -13 });
  const [hasPdf, setHasPdf] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);
  const [shelfFilter, setShelfFilter] = useState<"all" | "reading" | "not-started">("all");
  const [manualOpen, setManualOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [logSheetOpen, setLogSheetOpen] = useState(false);
  const [shelfSheetOpen, setShelfSheetOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [mobileRuleOpen, setMobileRuleOpen] = useState(false);
  const [shelfLogOpen, setShelfLogOpen] = useState(false);
  const [shelfNotesOpen, setShelfNotesOpen] = useState(false);
  const [closeSummary, setCloseSummary] = useState<ReaderCloseSummary | null>(null);
  const [closeSheetOpen, setCloseSheetOpen] = useState(false);
  // Synchronous latest today-session snapshot for the mobile close sheet:
  // notes attach to this already-flushed session and never re-add pages/time.
  const latestTodaySessionRef = useRef<ReadingSession | null>(null);
  const mobilePdfInputRef = useRef<HTMLInputElement>(null);
  const mobilePdfCreateInputRef = useRef<HTMLInputElement>(null);
  const mobileCoverInputRef = useRef<HTMLInputElement>(null);

  // Ensure a usable local copy: fresh local file wins; a missing/stale copy is
  // fetched from synced storage when the server has a newer PDF. Failures are
  // definitive and never block a usable local copy.
  const ensureLocalPdf = async (target: { id: string; pdfUploadedAt: string | null; pdfSizeBytes: number | null; coverUploadedAt?: string | null }): Promise<boolean> => {
    const local = await getBookFile(target.id).catch(() => null);
    if (local && target.pdfUploadedAt && local.syncedAt === target.pdfUploadedAt) return true;
    if (local && !target.pdfUploadedAt) {
      // Backfill: a PDF uploaded before sync existed migrates itself the first
      // time its book is opened on the device that holds it. Runs in the
      // background so opening stays instant, but surfaces sync errors instead
      // of failing silently.
      if (!syncBackfillInFlightRef.current.has(target.id)) {
        syncBackfillInFlightRef.current.add(target.id);
        void uploadBookPdfToSync(target.id, local.blob)
          .then(async (sync) => {
            if (sync.ok && sync.uploadedAt) {
              await putBookFile(target.id, local.blob, sync.uploadedAt).catch(() => {});
              setPdfStatus("Synced this PDF to your other devices.");
              void booksQuery.refetch();
            } else if (!sync.ok && !sync.unconfigured) {
              setPdfStatus(`This PDF works on this device, but cross-device sync failed: ${sync.reason}`);
            }
          })
          .finally(() => syncBackfillInFlightRef.current.delete(target.id));
      }
      return true;
    }
    if (local && target.pdfUploadedAt && target.pdfSizeBytes != null && local.blob.size === target.pdfSizeBytes) {
      await putBookFile(target.id, local.blob, target.pdfUploadedAt).catch(() => {});
      return true;
    }
    if (!target.pdfUploadedAt) return Boolean(local);
    setPdfStatus("Downloading your PDF from synced storage…");
    const downloaded = await downloadBookPdf(target.id);
    if ("ok" in downloaded && !downloaded.ok) {
      setPdfStatus(
        downloaded.unconfigured
          ? "Cross-device sync isn't configured yet, and no PDF is stored on this device for this book."
          : `Couldn't download the synced PDF: ${downloaded.reason}`,
      );
      return Boolean(local);
    }
    if ("blob" in downloaded) {
      await putBookFile(target.id, downloaded.blob, downloaded.uploadedAt).catch(() => {});
      setHasPdf(true);
      // Generate (and sync) the cover now that the PDF exists locally, so the
      // shelf/hero show the real cover instead of the cloth placeholder.
      void ensureBookCover(target.id, { coverUploadedAt: target.coverUploadedAt ?? null }).catch(() => {});
      return true;
    }
    return Boolean(local);
  };

  // Tapping a shelf book selects it and, when it has a PDF attached, opens
  // the reader right away at the saved current page (owner, 2026-12-12).
  const openBook = async (id: string) => {
    setSelectedBookId(id);
    const target = accountBooks.find((b) => b.id === id);
    const found = target ? await ensureLocalPdf(target).catch(() => false) : await hasBookFile(id).catch(() => false);
    if (found) setReaderOpen(true);
  };

  // Continue reading: re-check storage at click time (stale hasPdf state
  // must never silently fall through). When no PDF is on this device, say so
  // definitively — and keep the existing paper-book behavior of logging the
  // typed session, unchanged.
  const continueReading = async () => {
    if (!accountBook) return;
    const found = await ensureLocalPdf(accountBook).catch(() => false);
    if (found) {
      setHasPdf(true);
      setReaderOpen(true);
      return;
    }
    if (!accountBook.pdfUploadedAt) {
      setPdfStatus("No PDF is stored on this device for this book yet. Upload it with More → Upload PDF to read it here — you can still log a paper session below.");
    }
    void saveProgress();
  };
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const syncBackfillInFlightRef = useRef<Set<string>>(new Set());
  const pdfCreateInputRef = useRef<HTMLInputElement>(null);
  const readerRemainderRef = useRef(0);
  // Reading timer (minutes-mode rule): banks elapsed seconds across pause/resume.
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [loggedTimerMinutes, setLoggedTimerMinutes] = useState(0);
  const timerStartRef = useRef<number | null>(null);
  const timerBankedRef = useRef(0);
  const timerLoggedMinutesRef = useRef(0);
  const timerAutoLoggedRef = useRef(false);

  const accountBookId = accountBook?.id;
  useEffect(() => {
    if (!accountBookId) return;
    let cancelled = false;
    hasBookFile(accountBookId).then((found) => { if (!cancelled) setHasPdf(found); }).catch(() => {});
    return () => { cancelled = true; };
  }, [accountBookId]);

  useEffect(() => {
    return () => {
      if (coverPreview) URL.revokeObjectURL(coverPreview);
    };
  }, [coverPreview]);

  // Sync server state into local reading state only when the server snapshot
  // actually changes (book switch, refetch, linked habit, rule). Keying on a
  // server fingerprint — not local currentPage — prevents optimistic local
  // progress from being reverted, and prevents a previous book's page (the
  // old demo startPage 61) from leaking into a freshly created book.
  const syncedServerKey = useRef<string | null>(null);
  useEffect(() => {
    if (!accountBook) return;
    const serverKey = [
      accountBook.id,
      accountBook.habitId ?? "",
      accountBook.currentPage,
      accountBook.totalPages,
      accountBook.completionRule,
      accountBook.sessions.map((s) => `${s.id}:${s.endPage}:${s.pagesRead}:${s.minutes}`).join(","),
      accountBook.notes.map((n) => n.id).join(","),
    ].join("|");
    if (syncedServerKey.current === serverKey) return;
    syncedServerKey.current = serverKey;
    const nextState: ReadingState = {
      sessions: accountBook.sessions.map((session) => ({
        id: session.id,
        date: session.date,
        startPage: session.startPage,
        endPage: session.endPage,
        pagesRead: session.pagesRead,
        minutes: session.minutes,
        note: session.note,
      })),
      notes: accountBook.notes.map((note) => ({
        id: note.id,
        date: note.date,
        page: note.page,
        body: note.body,
      })),
      currentPage: accountBook.currentPage,
      linkedCheckIns: {},
      completionRule: accountBook.completionRule,
    };
    setReading(nextState);
    setPageInput(String(accountBook.currentPage));
  }, [accountBook]);

  // Reset per-book local UI only when the selected book actually changes, so
  // one book's cover preview/status cannot show on another.
  const lastBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!accountBook) return;
    if (lastBookIdRef.current === accountBook.id) return;
    lastBookIdRef.current = accountBook.id;
    setCoverPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setPdfStatus(null);
    setFeedback(null);
    latestTodaySessionRef.current = null;
    setCloseSheetOpen(false);
    setCloseSummary(null);
    timerBankedRef.current = 0;
    timerStartRef.current = null;
    timerLoggedMinutesRef.current = 0;
    timerAutoLoggedRef.current = false;
    setTimerSeconds(0);
    setTimerRunning(false);
    setLoggedTimerMinutes(0);
  }, [accountBook]);

  const todayKey = localDayKey();
  const totalPages = book?.totalPages ?? 0;
  const pagesRemaining = Math.max(0, totalPages - currentPage);
  const percent = totalPages > 0 ? Math.min(1, currentPage / totalPages) : 0;
  // Local optimistic check-in, falling back to the server's linked log so the
  // "met today" signal survives reloads.
  const todayCheckIn =
    (book?.habitId ? linkedCheckIns[linkKey(book.habitId, todayKey)] ?? null : null) ??
    (accountBook?.linkedCheckIn && accountBook.habitId
      ? {
          habitId: accountBook.habitId,
          date: accountBook.linkedCheckIn.date,
          status: 1,
          pagesRead: accountBook.linkedCheckIn.value ?? 0,
          minutes: 0,
          rule: accountBook.completionRule,
        }
      : null);
  const todaySession = sessions.find((session) => session.date === todayKey) ?? null;
  const todaySessionMinutes = todaySession?.minutes ?? 0;
  const todaySessionPages = todaySession?.pagesRead ?? 0;
  const parsedRule = parseRule(completionRule);

  const persistSession = async (nextSession: ReadingSession): Promise<boolean> => {
    if (!book) return false;
    const date = nextSession.date;
    if (date === localDayKey()) latestTodaySessionRef.current = nextSession;
    const didQualify = ruleMet(completionRule, nextSession.pagesRead, nextSession.minutes);
    setReading((current) => ({
      ...current,
      currentPage: Math.max(current.currentPage, nextSession.endPage),
      sessions: current.sessions.some((session) => session.date === date)
        ? current.sessions.map((session) => (session.date === date ? nextSession : session))
        : [...current.sessions, nextSession],
      linkedCheckIns: didQualify && book.habitId
        ? {
            ...current.linkedCheckIns,
            [linkKey(book.habitId, date)]: {
              habitId: book.habitId,
              date,
              status: 1,
              pagesRead: nextSession.pagesRead,
              minutes: nextSession.minutes,
              rule: completionRule,
            },
          }
        : current.linkedCheckIns,
    }));
    // Keep "Stopped on page" automated: always reflect the furthest page logged.
    setPageInput(String(nextSession.endPage));
    if (accountBook) {
      try {
        await upsertSession.mutateAsync({
          bookId: accountBook.id,
          date,
          startPage: nextSession.startPage,
          endPage: nextSession.endPage,
          pagesRead: nextSession.pagesRead,
          minutes: nextSession.minutes,
          note: nextSession.note,
          completionRule,
        });
      } catch {
        setFeedback("Saved locally in preview, but the account sync failed.");
        return false;
      }
    }
    return true;
  };

  // Latest-value refs so the timer interval (which outlives individual
  // renders) always logs against current sessions/page/rule.
  const timerContextRef = useRef({ sessions, currentPage, completionRule });
  const persistLatestRef = useRef(persistSession);
  useEffect(() => {
    timerContextRef.current = { sessions, currentPage, completionRule };
    persistLatestRef.current = persistSession;
  });

  // Monotonic clock for the timer: immune to wall-clock changes (and to
  // frozen Date mocks in test harnesses).
  const timerElapsedSeconds = () =>
    timerBankedRef.current +
    (timerStartRef.current != null ? Math.max(0, (performance.now() - timerStartRef.current) / 1000) : 0);

  const startTimer = () => {
    if (timerStartRef.current == null) timerStartRef.current = performance.now();
    setTimerRunning(true);
  };

  const pauseTimer = () => {
    if (timerStartRef.current != null) {
      timerBankedRef.current += Math.max(0, (performance.now() - timerStartRef.current) / 1000);
      timerStartRef.current = null;
    }
    setTimerSeconds(Math.floor(timerBankedRef.current));
    setTimerRunning(false);
  };

  const resetTimer = () => {
    timerStartRef.current = null;
    timerBankedRef.current = 0;
    timerLoggedMinutesRef.current = 0;
    timerAutoLoggedRef.current = false;
    setTimerSeconds(0);
    setTimerRunning(false);
    setLoggedTimerMinutes(0);
  };

  /** Log whole minutes banked from the timer that have not been sent yet. */
  const logElapsedMinutes = async () => {
    const wholeMinutes = Math.floor(timerElapsedSeconds() / 60);
    const delta = wholeMinutes - timerLoggedMinutesRef.current;
    if (delta <= 0) {
      // Never fail silently: explain whether minutes are already logged or not yet banked.
      const target = parseRule(timerContextRef.current.completionRule).amount;
      setFeedback(
        timerLoggedMinutesRef.current > 0
          ? `Already logged — ${timerLoggedMinutesRef.current} timer min recorded today${timerLoggedMinutesRef.current >= target ? ` and the ${target} min rule is met` : ""}.`
          : "No timer minutes to log yet — start the timer and let it run first.",
      );
      return;
    }
    const { sessions: latestSessions, currentPage: latestPage } = timerContextRef.current;
    const date = localDayKey();
    const previous = latestSessions.find((session) => session.date === date) ?? null;
    const nextSession: ReadingSession = {
      id: previous?.id ?? `s-${date}`,
      date,
      startPage: previous?.startPage ?? latestPage,
      endPage: previous?.endPage ?? latestPage,
      pagesRead: previous?.pagesRead ?? 0,
      minutes: (previous?.minutes ?? 0) + delta,
      note: previous?.note ?? null,
    };
    const persisted = await persistLatestRef.current(nextSession);
    if (!persisted) {
      timerAutoLoggedRef.current = false;
      return;
    }
    timerLoggedMinutesRef.current = wholeMinutes;
    setLoggedTimerMinutes(wholeMinutes);
    const target = parseRule(timerContextRef.current.completionRule).amount;
    setFeedback(
      nextSession.minutes >= target
        ? `Timer session logged — ${target} min rule met.`
        : `Timer minutes logged (${delta} min). ${target - nextSession.minutes} more min to reach the rule.`,
    );
  };

  // Tick the timer while running; pause automatically when the tab hides or
  // the browser window loses focus so away time never counts, and auto-log once
  // when the target is reached.
  useEffect(() => {
    if (!timerRunning) return;
    const tick = () => {
      if (document.visibilityState === "hidden" || !document.hasFocus()) {
        pauseTimer();
        return;
      }
      const elapsed = timerElapsedSeconds();
      setTimerSeconds(Math.floor(elapsed));
      const { amount, kind } = parseRule(timerContextRef.current.completionRule);
      if (kind === "minutes" && !timerAutoLoggedRef.current && elapsed >= amount * 60) {
        timerAutoLoggedRef.current = true;
        void logElapsedMinutes();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") pauseTimer();
    };
    const onBlur = () => pauseTimer();
    const id = setInterval(tick, 250);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onBlur);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning]);

  const handleReaderProgress = (delta: ReaderProgressDelta) => {
    if (!book) return;
    const date = localDayKey();
    const previous = sessions.find((session) => session.date === date) ?? null;
    readerRemainderRef.current += delta.minutesDeltaSeconds;
    const wholeMinutes = Math.floor(readerRemainderRef.current / 60);
    readerRemainderRef.current -= wholeMinutes * 60;
    // Opening and closing the reader without turning a page (or banking a
    // full minute) must not log a phantom session at the resume page.
    if (delta.pagesReadDelta === 0 && wholeMinutes === 0) return;
    const nextSession: ReadingSession = {
      id: previous?.id ?? `s-${date}`,
      date,
      startPage: previous?.startPage ?? delta.burstStartPage,
      endPage: Math.max(previous?.endPage ?? delta.burstStartPage, delta.furthestPage),
      pagesRead: (previous?.pagesRead ?? 0) + delta.pagesReadDelta,
      minutes: (previous?.minutes ?? 0) + wholeMinutes,
      note: previous?.note ?? null,
    };
    latestTodaySessionRef.current = nextSession;
    void persistSession(nextSession);
  };

  /**
   * "Nice session" → Log session. Progress was already flushed by the reader
   * (periodic flushes + close); this only attaches a note to that session (or
   * creates a 0-page/0-minute note session when nothing was flushed yet).
   * It must never add summary.activeSeconds / summary.pagesAdvanced again.
   */
  const handleSessionCloseLog = async (note: string) => {
    const trimmed = note.trim();
    const date = localDayKey();
    const latest =
      latestTodaySessionRef.current && latestTodaySessionRef.current.date === date
        ? latestTodaySessionRef.current
        : sessions.find((session) => session.date === date) ?? null;
    if (trimmed) {
      const nextSession: ReadingSession = latest
        ? { ...latest, note: trimmed }
        : {
            id: `s-${date}`,
            date,
            startPage: closeSummary?.startPage ?? currentPage,
            endPage: closeSummary?.startPage ?? currentPage,
            pagesRead: 0,
            minutes: 0,
            note: trimmed,
          };
      latestTodaySessionRef.current = nextSession;
      const persisted = await persistSession(nextSession);
      if (!persisted) {
        setCloseSheetOpen(false);
        setCloseSummary(null);
        return;
      }
    }
    setCloseSheetOpen(false);
    setCloseSummary(null);
    toast.success(trimmed ? "Session note saved." : "Progress saved.");
  };

  const onPdfFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !accountBook) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setPdfStatus("That file is not a PDF.");
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setPdfStatus(`PDFs must be ${MAX_PDF_LABEL} or smaller on this device. This file is ${(file.size / 1024 / 1024).toFixed(1)} MB.`);
      return;
    }
    if (!(await hasPdfHeader(file))) {
      setPdfStatus("That file isn't a PDF — its contents don't start with %PDF. Choose a real PDF file.");
      return;
    }
    setPdfStatus("Reading PDF…");
    let stage: "read" | "save" = "read";
    try {
      const { GlobalWorkerOptions, getDocument } = await import("pdfjs-dist");
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const buffer = await file.arrayBuffer();
      const doc = await getDocument({ data: buffer }).promise;
      const pages = doc.numPages;
      stage = "save";
      await putBookFile(accountBook.id, file);
      const cover = await renderPdfCover(doc as unknown as { getPage: (pageNumber: number) => Promise<PdfPageLike> });
      if (cover) {
        await putBookCover(accountBook.id, cover);
        notifyCoverUpdated(accountBook.id);
      }
      // Never overwrite the user's title with PDF metadata (print-to-PDF
      // files often carry junk titles like "about:blank").
      await updateBook.mutateAsync({
        bookId: accountBook.id,
        patch: { totalPages: pages },
      });
      setHasPdf(true);
      const sync = await uploadBookPdfToSync(accountBook.id, file);
      if (cover) {
        const coverSync = await uploadBookCoverToSync(accountBook.id, cover).catch(() => null);
        if (coverSync?.ok && coverSync.uploadedAt) {
          await putBookCover(accountBook.id, cover, coverSync.uploadedAt).catch(() => {});
        }
      }
      if (sync.ok) {
        if (sync.uploadedAt) await putBookFile(accountBook.id, file, sync.uploadedAt).catch(() => {});
        void booksQuery.refetch();
        setPdfStatus(`PDF attached — ${pages} pages. Synced to all your devices; progress tracks automatically.`);
      } else if (sync.unconfigured) {
        setPdfStatus(`PDF attached — ${pages} pages on this device. Cross-device sync isn't configured yet.`);
      } else {
        setPdfStatus(`PDF attached — ${pages} pages on this device. Sync failed: ${sync.reason} It will retry next time you open the book.`);
      }
    } catch (error) {
      setPdfStatus(pdfFailureReason(error, stage));
    }
  };

  const saveProgress = async (): Promise<boolean> => {
    if (!book) return false;
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isFinite(parsed)) {
      setFeedback("Enter the page you stopped on.");
      return false;
    }
    const nextPage = Math.min(totalPages, Math.max(currentPage, parsed));
    const minutes = Math.max(0, Number.parseInt(minutesInput, 10) || 0);
    const pagesRead = Math.max(0, nextPage - currentPage);
    if (pagesRead === 0 && minutes === 0) {
      setFeedback("Move the page forward or add minutes to log this session.");
      return false;
    }

    const date = localDayKey();
    const previous = sessions.find((session) => session.date === date) ?? null;
    const nextSession: ReadingSession = {
      id: previous?.id ?? `s-${date}`,
      date,
      startPage: previous?.startPage ?? currentPage,
      endPage: Math.max(previous?.endPage ?? currentPage, nextPage),
      pagesRead: (previous?.pagesRead ?? 0) + pagesRead,
      minutes: (previous?.minutes ?? 0) + minutes,
      note: sessionNote.trim() || previous?.note || null,
    };

    const didQualify = ruleMet(completionRule, nextSession.pagesRead, nextSession.minutes);
    const persisted = await persistSession(nextSession);
    if (!persisted) return false;

    setPageInput(String(nextSession.endPage));
    setMinutesInput("");
    setSessionNote("");
    setFeedback(
      didQualify && book.habitId
        ? `Logged and linked to your reading habit — ${ruleLabel(completionRule)} rule met.`
        : didQualify
          ? `Logged — ${ruleLabel(completionRule)} rule met. Link a habit below to log check-ins automatically.`
          : `Logged. ${ruleLabel(completionRule)} not met yet, so no completion was recorded.`
    );
    return true;
  };

  const undoTodaysSession = async () => {
    if (!book) return;
    const date = localDayKey();
    const existing = sessions.find((session) => session.date === date);
    if (!existing) {
      setFeedback("Nothing logged today to undo.");
      return;
    }
    setReading((current) => {
      const nextCheckIns = { ...current.linkedCheckIns };
      delete nextCheckIns[linkKey(book.habitId, date)];
      return {
        ...current,
        currentPage: existing.startPage,
        sessions: current.sessions.filter((session) => session.date !== date),
        linkedCheckIns: nextCheckIns,
      };
    });
    if (accountBook) {
      try {
        await deleteSession.mutateAsync({ bookId: accountBook.id, date });
      } catch {
        setFeedback("Local preview was undone, but the account sync failed.");
        return;
      }
    }
    setPageInput(String(existing.startPage));
    setFeedback("Today's session and linked check-in were undone.");
  };

  const addNote = async () => {
    const body = noteBody.trim();
    if (!body) return;
    const page = Number.parseInt(notePage, 10);
    const note: ReadingNote = {
      id: `n-${Date.now()}`,
      date: localDayKey(),
      page: Number.isFinite(page) ? page : null,
      body,
    };
    setReading((current) => ({ ...current, notes: [...current.notes, note] }));
    setNoteBody("");
    setNotePage("");
    if (accountBook) {
      try {
        await createNote.mutateAsync({
          bookId: accountBook.id,
          date: note.date,
          page: note.page,
          body: note.body,
        });
      } catch {
        setFeedback("Note saved locally in preview, but the account sync failed.");
      }
    }
  };

  const onPdfFileCreate = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setPdfStatus("That file is not a PDF.");
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setPdfStatus(`PDFs must be ${MAX_PDF_LABEL} or smaller on this device. This file is ${(file.size / 1024 / 1024).toFixed(1)} MB.`);
      return;
    }
    if (!(await hasPdfHeader(file))) {
      setPdfStatus("That file isn't a PDF — its contents don't start with %PDF. Choose a real PDF file.");
      return;
    }
    setPdfStatus("Reading PDF…");
    let stage: "read" | "save" = "read";
    try {
      const { GlobalWorkerOptions, getDocument } = await import("pdfjs-dist");
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const buffer = await file.arrayBuffer();
      const doc = await getDocument({ data: buffer }).promise;
      const pages = doc.numPages;
      stage = "save";
      const meta = await doc.getMetadata().catch(() => null);
      const info = meta?.info as { Title?: string; Author?: string } | undefined;
      const metaTitle = info?.Title?.trim();
      const title = metaTitle && metaTitle !== "about:blank" ? metaTitle : file.name.replace(/\.pdf$/i, "");
      const author = info?.Author?.trim() || "Unknown author";
      const created = await createBook.mutateAsync({
        title,
        author,
        habitId: newBookHabitId === "none" ? null : newBookHabitId,
        totalPages: pages,
        currentPage: 0,
        completionRule: "page-10",
        coverImageUrl: null,
      });
      const newBookId = created.book.id;
      await putBookFile(newBookId, file);
      const cover = await renderPdfCover(doc as unknown as { getPage: (pageNumber: number) => Promise<PdfPageLike> });
      if (cover) {
        await putBookCover(newBookId, cover);
        notifyCoverUpdated(newBookId);
      }
      setSelectedBookId(newBookId);
      setHasPdf(true);
      setReaderOpen(true);
      const sync = await uploadBookPdfToSync(newBookId, file);
      if (cover) {
        const coverSync = await uploadBookCoverToSync(newBookId, cover).catch(() => null);
        if (coverSync?.ok && coverSync.uploadedAt) {
          await putBookCover(newBookId, cover, coverSync.uploadedAt).catch(() => {});
        }
      }
      if (sync.ok) {
        if (sync.uploadedAt) await putBookFile(newBookId, file, sync.uploadedAt).catch(() => {});
        void booksQuery.refetch();
        setPdfStatus(`"${title}" attached — ${pages} pages. Synced to all your devices.`);
      } else if (sync.unconfigured) {
        setPdfStatus(`"${title}" attached — ${pages} pages on this device. Cross-device sync isn't configured yet.`);
      } else {
        setPdfStatus(`"${title}" attached — ${pages} pages on this device. Sync failed: ${sync.reason}`);
      }
    } catch (error) {
      setPdfStatus(pdfFailureReason(error, stage));
    }
  };

  const createManualBook = async () => {
    const title = newBookTitle.trim();
    const pages = Number.parseInt(newBookPages, 10);
    const current = Number.parseInt(newBookCurrent, 10) || 0;
    if (!title || !Number.isFinite(pages) || pages < 1) {
      setPdfStatus("Enter a title and a total page count.");
      return;
    }
    try {
      const created = await createBook.mutateAsync({
        title,
        author: newBookAuthor.trim() || "Unknown author",
        habitId: newBookHabitId === "none" ? null : newBookHabitId,
        totalPages: pages,
        currentPage: Math.min(Math.max(0, current), pages),
        completionRule: "page-10",
        coverImageUrl: null,
      });
      setSelectedBookId(created.book.id);
      setPdfStatus(`"${title}" added to your bookshelf.`);
    } catch (error) {
      setPdfStatus(`Could not add that book: ${errorMessage(error)}`);
    }
  };

  const resetProgress = async () => {
    if (!accountBook) return;
    try {
      await updateBook.mutateAsync({ bookId: accountBook.id, patch: { currentPage: 0 } });
      try {
        window.localStorage.removeItem(`daymark-reading-pos:${accountBook.id}`);
      } catch {
        // Storage may be unavailable (private mode); server page still resets.
      }
      setPageInput("0");
      setFeedback("Progress reset to page 1. The reader will resume from the start.");
    } catch {
      setFeedback("Could not reset progress. Try again.");
    }
  };

  const changeCompletionRule = async (rule: CompletionRule) => {
    setReading((current) => ({ ...current, completionRule: rule }));
    if (!accountBook) return;
    try {
      await updateBook.mutateAsync({ bookId: accountBook.id, patch: { completionRule: rule } });
    } catch {
      setFeedback("Could not save the completion rule. Try again.");
    }
  };

  const deleteCurrentBook = async () => {
    if (!accountBook || !book) return;
    if (
      !window.confirm(
        `Delete "${book.title}"? Its reading sessions and notes will be removed, and the PDF stored on this device will be deleted. This cannot be undone.`,
      )
    ) {
      return;
    }
    const title = book.title;
    const bookId = accountBook.id;
    const wasOnlyBook = accountBooks.length <= 1;
    try {
      await deleteBook.mutateAsync(bookId);
      await deleteBookFile(bookId).catch(() => {});
      try {
        window.localStorage.removeItem(`daymark-reading-pos:${bookId}`);
      } catch {
        // Storage may be unavailable (private mode).
      }
      setReaderOpen(false);
      setCloseSheetOpen(false);
      setCloseSummary(null);
      setSelectedBookId(null);
      if (wasOnlyBook) {
        setPdfStatus(`"${title}" deleted. Upload a PDF or add a book manually to start again.`);
      }
    } catch {
      setFeedback("Could not delete this book. Try again.");
    }
  };

  const linkHabit = async (value: string) => {
    if (!accountBook) return;
    const habitId = value === "none" ? null : value;
    try {
      await updateBook.mutateAsync({ bookId: accountBook.id, patch: { habitId } });
      const habitName = habitOptions.find((habit) => habit.id === habitId)?.name;
      setFeedback(
        habitId
          ? `Linked to “${habitName ?? "habit"}” — qualifying reading sessions will log a check-in there.`
          : "Habit unlinked — reading sessions will no longer log check-ins.",
      );
    } catch {
      setFeedback("Could not update the linked habit. Try again.");
    }
  };

  const handleCoverFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const url = URL.createObjectURL(file);
    setCoverPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return url;
    });
    if (accountBook) {
      putBookCover(accountBook.id, file)
        .then(() => {
          notifyCoverUpdated(accountBook.id);
          // Sync uploaded covers too (image types only).
          if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            void uploadBookCoverToSync(accountBook.id, file).catch(() => {});
          }
        })
        .catch(() => {});
      setFeedback("Cover updated on this device. Without an uploaded cover, the book's PDF first page is shown.");
    }
  };

  const handleMobileLogSession = async () => {
    const saved = await saveProgress();
    if (saved) setLogSheetOpen(false);
  };

  const handleReaderClosed = (summary?: ReaderCloseSummary) => {
    setReaderOpen(false);
    if (summary && typeof window !== "undefined" && window.matchMedia("(max-width: 47.99rem)").matches) {
      setCloseSummary(summary);
      setCloseSheetOpen(true);
    }
  };

  if (!mounted) {
    return (
      <div className={styles.page} role="status" aria-label="Loading reading hub">
        <HeaderSkeleton />
        <Skeleton aria-hidden="true" className="h-64 rounded-xl" />
      </div>
    );
  }

  if (booksQuery.isPending) {
    return (
      <div className={styles.page} role="status" aria-label="Loading your books">
        <GrowSectionNav />
        <HeaderSkeleton />
        <RowsSkeleton rows={4} />
      </div>
    );
  }

  if (selectedBookId && !accountBook) {
    // A book was just created/selected but its detail has not arrived yet —
    // show a skeleton instead of flashing the empty state or another book.
    return (
      <div className={styles.page} role="status" aria-label="Loading book">
        <GrowSectionNav />
        <Skeleton aria-hidden="true" className="h-8 w-64" />
        <Skeleton aria-hidden="true" className="h-64 rounded-xl" />
        <Skeleton aria-hidden="true" className="h-40 rounded-xl" />
      </div>
    );
  }

  if (!accountBook) {
    return (
      <div className={styles.page}>
        <div className="space-y-4 md:hidden">
          <GrowSectionNav />
          <div className="flex items-end justify-between gap-3">
            <h1 className="font-serif text-2xl leading-tight font-medium">Reading</h1>
            <p className="text-right text-xs text-muted-foreground">
              <span className="block text-sm font-semibold text-foreground tabular-nums">0 pages · 0 min</span>
              <span className="block">this week</span>
            </p>
          </div>
          <section className="space-y-4 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
            <div>
              <h2 className="font-serif text-xl font-medium">Start reading</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Upload a PDF of the book you&rsquo;re reading — ETHOS tracks your progress automatically
                as you read it in the built-in reader. The file stays on this device.
              </p>
            </div>
            <input
              ref={mobilePdfCreateInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-label="Upload a PDF book"
              onChange={(event) => void onPdfFileCreate(event)}
            />
            <button
              type="button"
              onClick={() => mobilePdfCreateInputRef.current?.click()}
              disabled={createBook.isPending}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] disabled:opacity-60"
            >
              <Upload className="size-4" aria-hidden="true" /> Upload PDF book
            </button>
            <button
              type="button"
              aria-expanded={manualOpen}
              onClick={() => setManualOpen((open) => !open)}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-medium"
            >
              Add paper book manually
            </button>
            {pdfStatus ? (
              <p role="status" className="text-sm text-muted-foreground">{pdfStatus}</p>
            ) : null}
            {manualOpen ? (
              <div className="space-y-3 border-t border-border pt-3">
                <label className="block text-xs font-medium text-muted-foreground">
                  Title
                  <Input className="mt-1 h-11 text-sm" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="Book title" aria-label="New book title" />
                </label>
                <label className="block text-xs font-medium text-muted-foreground">
                  Author
                  <Input className="mt-1 h-11 text-sm" value={newBookAuthor} onChange={(event) => setNewBookAuthor(event.target.value)} placeholder="Author (optional)" aria-label="New book author" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-medium text-muted-foreground">
                    Total pages
                    <Input className="mt-1 h-11 text-sm" inputMode="numeric" type="number" min={1} value={newBookPages} onChange={(event) => setNewBookPages(event.target.value)} aria-label="New book total pages" />
                  </label>
                  <label className="block text-xs font-medium text-muted-foreground">
                    Current page
                    <Input className="mt-1 h-11 text-sm" inputMode="numeric" type="number" min={0} value={newBookCurrent} onChange={(event) => setNewBookCurrent(event.target.value)} aria-label="New book current page" />
                  </label>
                </div>
                <label className="block text-xs font-medium text-muted-foreground">
                  Link to habit (optional)
                  <Select value={newBookHabitId} onValueChange={setNewBookHabitId}>
                    <SelectTrigger className="mt-1 w-full" aria-label="Link new book to habit">
                      <SelectValue placeholder="No linked habit" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No linked habit</SelectItem>
                      {habitOptions.map((habit) => (
                        <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <button
                  type="button"
                  onClick={() => void createManualBook()}
                  disabled={createBook.isPending}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-medium disabled:opacity-60"
                >
                  <Plus className="size-4" aria-hidden="true" /> Add book manually
                </button>
              </div>
            ) : null}
          </section>
        </div>

        <div className="hidden md:block">
          <GrowSectionNav />
          <Card className="mt-6 border-border bg-card">
            <CardHeader>
              <CardTitle>Start reading</CardTitle>
              <CardDescription>
                Upload a PDF of the book you&rsquo;re reading — ETHOS tracks your progress automatically
                as you read it in the built-in reader. The file stays on this device.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  aria-label="Upload a PDF book"
                  onChange={(event) => void onPdfFileCreate(event)}
                />
                <Button onClick={() => pdfInputRef.current?.click()} disabled={createBook.isPending}>
                  <Upload className="size-4" aria-hidden="true" /> Upload a PDF book
                </Button>
                {pdfStatus ? (
                  <span role="status" className="text-sm text-muted-foreground">{pdfStatus}</span>
                ) : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Title
                  <Input className="mt-1 h-8 text-sm" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="Book title" aria-label="New book title" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  Author
                  <Input className="mt-1 h-8 text-sm" value={newBookAuthor} onChange={(event) => setNewBookAuthor(event.target.value)} placeholder="Author (optional)" aria-label="New book author" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  Total pages
                  <Input className="mt-1 h-8 text-sm" inputMode="numeric" type="number" min={1} value={newBookPages} onChange={(event) => setNewBookPages(event.target.value)} aria-label="New book total pages" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  Current page
                  <Input className="mt-1 h-8 text-sm" inputMode="numeric" type="number" min={0} value={newBookCurrent} onChange={(event) => setNewBookCurrent(event.target.value)} aria-label="New book current page" />
                </label>
                <label className="text-xs font-medium text-muted-foreground sm:col-span-2">
                  Link to habit (optional)
                  <Select value={newBookHabitId} onValueChange={setNewBookHabitId}>
                    <SelectTrigger className="mt-1 w-full" aria-label="Link new book to habit">
                      <SelectValue placeholder="No linked habit" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No linked habit</SelectItem>
                      {habitOptions.map((habit) => (
                        <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="mt-1 block font-normal">
                    Qualifying reading sessions log a check-in on this habit. You can change it later on the book.
                  </span>
                </label>
              </div>
              <Button variant="outline" onClick={() => void createManualBook()} disabled={createBook.isPending}>
                <Plus className="size-4" aria-hidden="true" /> Add book manually
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (!book) return null;

  const pageOfBook = (entry: (typeof accountBooks)[number]) => (entry.id === accountBook.id ? currentPage : entry.currentPage);
  const startedCount = accountBooks.filter((entry) => pageOfBook(entry) > 0).length;
  const visibleBooks = accountBooks.filter((entry) => {
    const entryPage = pageOfBook(entry);
    if (shelfFilter === "reading" && entryPage <= 0) return false;
    if (shelfFilter === "not-started" && entryPage > 0) return false;
    const query = shelfQuery.trim().toLowerCase();
    return !query || entry.title.toLowerCase().includes(query) || entry.author.toLowerCase().includes(query);
  });

  // Hero week totals across the whole shelf (last 7 days incl. today).
  const heroWeekFrom = format(addDaysToDate(new Date(), -6), "yyyy-MM-dd");
  let weekPages = 0;
  let weekMinutes = 0;
  for (const entry of accountBooks) {
    for (const session of entry.sessions ?? []) {
      if (session.date >= heroWeekFrom && session.date <= todayKey) {
        weekPages += session.pagesRead;
        weekMinutes += session.minutes;
      }
    }
  }

  // Finish-by pace rows (mock): your rule's pace first, then 10 and 15/day.
  const paceRates = [...new Set([parsedRule.kind === "pages" ? parsedRule.amount : 5, 10, 15])];
  const paceRows = paceRates.map((rate, index) => ({
    label: index === 0 ? `${rate} pages · your habit` : `${rate} pages`,
    finish: pagesRemaining === 0
      ? "Finished"
      : format(addDaysToDate(new Date(), Math.ceil(pagesRemaining / rate)), "MMM d, yyyy"),
  }));

  const loggedToday = Boolean(todaySession || todayCheckIn);

  return (
    <div className={cn(styles.page, pageStyles.readingPageRoot)}>
      <div className="space-y-4 md:hidden">
        <GrowSectionNav />

        <div className="flex items-end justify-between gap-3">
          <h1 className="font-serif text-2xl leading-tight font-medium">Reading</h1>
          <p className="text-right text-xs text-muted-foreground">
            <span className="block text-sm font-semibold text-foreground tabular-nums">
              {weekPages} pages · {weekMinutes} min
            </span>
            <span className="block">this week</span>
          </p>
        </div>

        <section className="space-y-4 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
          <div className="flex gap-4">
            <div className="h-28 w-20 shrink-0 overflow-hidden rounded-lg bg-muted shadow-sm">
              {coverPreview ? (
                // eslint-disable-next-line @next/next/no-img-element -- user-uploaded cover stored on this device
                <img src={coverPreview} alt={`Cover for ${book.title}`} className="h-full w-full object-cover" />
              ) : (
                <BookArt
                  key={book.id}
                  bookId={book.id}
                  coverImageUrl={accountBook.coverImageUrl}
                  coverUploadedAt={accountBook.coverUploadedAt}
                  title={book.title}
                  author={book.author}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Currently reading
              </p>
              <h2 className="mt-1 font-serif text-xl leading-tight font-medium line-clamp-2">{book.title}</h2>
              <p className="mt-0.5 truncate text-sm text-muted-foreground">{book.author}</p>
              <p className="mt-2 flex items-baseline gap-1">
                <span className="font-serif text-3xl leading-none font-medium tabular-nums">{currentPage}</span>
                <span className="text-xs text-muted-foreground">of {totalPages || "?"} pages</span>
              </p>
            </div>
          </div>
          <div className="space-y-3">
            <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" aria-hidden="true">
              <div
                className="h-full rounded-full bg-[#F2C744]"
                style={{ width: `${Math.round(percent * 100)}%` }}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void continueReading()}
                className="min-h-12 flex-1 rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308]"
              >
                Continue reading
              </button>
              <button
                type="button"
                aria-label="More book actions"
                aria-haspopup="dialog"
                aria-expanded={mobileActionsOpen}
                onClick={() => setMobileActionsOpen(true)}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground"
              >
                <MoreHorizontal className="size-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        <section className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3.5 shadow-sm">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Log today&apos;s reading</p>
            <span
              className="mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              style={
                loggedToday
                  ? { backgroundColor: "#dceadf", color: "#1f4f37" }
                  : { backgroundColor: "#f6ecd2", color: "#7a5510" }
              }
            >
              {loggedToday
                ? `Logged today · ${todaySessionPages} pages / ${todaySessionMinutes} min`
                : "Not logged yet today"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLogSheetOpen(true)}
            className="min-h-11 shrink-0 rounded-xl border border-border px-4 text-sm font-semibold"
          >
            Log
          </button>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-medium">On the shelf</h2>
            <button
              type="button"
              onClick={() => setShelfSheetOpen(true)}
              className="min-h-11 shrink-0 px-1 text-right text-sm font-medium text-muted-foreground"
            >
              {accountBooks.length} books · See all
            </button>
          </div>
          {accountBooks.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              No books on the shelf yet — upload a PDF or add one manually.
            </p>
          ) : (
            <div className="flex flex-nowrap gap-3 overflow-x-auto snap-x snap-mandatory pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {accountBooks.map((entry) => {
                const entryPage = entry.id === accountBook.id ? currentPage : entry.currentPage;
                const entryPercent = entry.totalPages > 0 ? Math.min(1, entryPage / entry.totalPages) : 0;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => void openBook(entry.id)}
                    className="w-[104px] shrink-0 snap-start text-left"
                  >
                    <span className="block aspect-[3/4] overflow-hidden rounded-lg bg-muted shadow-sm">
                      <BookArt
                        bookId={entry.id}
                        coverImageUrl={entry.coverImageUrl}
                        coverUploadedAt={entry.coverUploadedAt}
                        title={entry.title}
                        author={entry.author}
                      />
                    </span>
                    <span className="mt-1.5 block truncate text-sm font-medium">{entry.title}</span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" aria-hidden="true">
                      <span
                        className="block h-full rounded-full bg-[#F2C744]"
                        style={{ width: `${Math.round(entryPercent * 100)}%` }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {pdfStatus ? (
          <p role="status" className="text-sm text-muted-foreground">{pdfStatus}</p>
        ) : null}
        {feedback ? (
          <p role="status" className="text-sm text-muted-foreground">{feedback}</p>
        ) : null}

        <input
          ref={mobilePdfInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          aria-label="Upload PDF for this book"
          onChange={(event) => void onPdfFile(event)}
        />
        <input
          ref={mobilePdfCreateInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          aria-label="Upload a PDF book"
          onChange={(event) => void onPdfFileCreate(event)}
        />
        <input
          ref={mobileCoverInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Upload a cover image for this book"
          onChange={(event) => handleCoverFile(event)}
        />
      </div>

      <div className="hidden md:block">
        <GrowSectionNav />

        <section className={pageStyles.readingHero} aria-label="Your reading week">
        <div>
          <p className={pageStyles.heroEyebrow}>Your private reading room</p>
          <h2 className={pageStyles.heroTitle}>A little more room to read.</h2>
          <p className={pageStyles.heroSub}>Keep your place, notice what stays with you, and return when you&apos;re ready.</p>
        </div>
        <div className={pageStyles.heroStats}>
          <div>
            <p className={pageStyles.heroStatValue}>{weekPages}</p>
            <p className={pageStyles.heroStatLabel}>pages this week</p>
          </div>
          <div>
            <p className={pageStyles.heroStatValue}>
              {weekMinutes}
              <small> min</small>
            </p>
            <p className={pageStyles.heroStatLabel}>read this week</p>
          </div>
        </div>
      </section>

      <div className={pageStyles.readingLayout}>
        <div className={pageStyles.mainCol}>
          {/* Currently reading */}
          <Card className="border-border bg-card">
            <CardContent className="space-y-6 pt-6">
              <div className="grid gap-6 md:grid-cols-[11rem_1fr]">
                <div className="space-y-2">
                  <div
                    className={cn(bookStyles.stage, "pb-3")}
                    onMouseMove={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      const px = (event.clientX - rect.left) / rect.width - 0.5;
                      const py = (event.clientY - rect.top) / rect.height - 0.5;
                      setBookTilt({ x: Math.max(-6, Math.min(6, -py * 10)), y: Math.max(-21, Math.min(-5, -13 + px * 14)) });
                    }}
                    onMouseLeave={() => setBookTilt({ x: 1, y: -13 })}
                  >
                    <div
                      className={cn(bookStyles.book3d, bookStyles.bookLarge)}
                      style={{ "--tiltY": `${bookTilt.y}deg`, "--tiltX": `${bookTilt.x}deg` } as React.CSSProperties}
                    >
                      <span className={bookStyles.spine} aria-hidden="true" />
                      <span className={bookStyles.pages} aria-hidden="true" />
                      <div className={cn(bookStyles.front, "aspect-[9/12] w-full bg-[var(--cream)]")}>
                        {coverPreview ? (
                          // eslint-disable-next-line @next/next/no-img-element -- user-uploaded cover stored on this device
                          <img src={coverPreview} alt={`Cover for ${book.title}`} className="h-full w-full object-cover" />
                        ) : (
                          <BookArt key={book.id} bookId={book.id} coverImageUrl={accountBook?.coverImageUrl} coverUploadedAt={accountBook?.coverUploadedAt} title={book.title} author={book.author} />
                        )}
                      </div>
                    </div>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                    <ImagePlus className="size-3" aria-hidden="true" />
                    <span>Upload cover</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      aria-label="Upload a cover image for this book"
                      onChange={(event) => handleCoverFile(event)}
                    />
                  </label>
                </div>
                <div className="min-w-0 space-y-3">
                  <div>
                    <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Currently reading</p>
                    <h2 className="mt-1.5 font-[var(--font-newsreader)] text-[1.7rem] leading-tight font-medium">{book.title}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{book.author}</p>
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <p className="m-0">
                      <span className="font-[var(--font-newsreader)] text-4xl leading-none font-medium tabular-nums">{currentPage}</span>{" "}
                      <span className="text-sm text-muted-foreground">of {totalPages} pages</span>
                    </p>
                    <span className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground tabular-nums">
                      {formatPercent(percent)} complete
                    </span>
                  </div>
                  <div className={styles.barTrack} aria-hidden="true">
                    <div className={styles.barFill} style={{ width: `${Math.round(percent * 100)}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground">{pagesRemaining} pages remaining</p>
                  {accountBook ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        ref={pdfInputRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        className="sr-only"
                        aria-label="Upload PDF for this book"
                        onChange={(event) => void onPdfFile(event)}
                      />
                      <Button onClick={() => void continueReading()}>
                        Continue reading
                      </Button>
                      <Button variant="outline" disabled={!hasPdf} onClick={() => setReaderOpen(true)}>
                        Read PDF
                      </Button>
                      <div className="relative">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-haspopup="menu"
                          aria-expanded={moreOpen}
                          onClick={() => setMoreOpen((open) => !open)}
                        >
                          More <span aria-hidden="true">▾</span>
                        </Button>
                        {moreOpen ? (
                          <div role="menu" aria-label="More book actions" className="absolute right-0 bottom-full z-20 mb-1 w-52 rounded-lg border border-border bg-popover p-1 shadow-lg">
                            <button type="button" role="menuitem" className={pageStyles.menuItem} onClick={() => { setMoreOpen(false); pdfInputRef.current?.click(); }}>
                              {hasPdf ? "Replace PDF" : "Upload PDF"}
                            </button>
                            <button type="button" role="menuitem" className={pageStyles.menuItem} onClick={() => { setMoreOpen(false); void undoTodaysSession(); }}>
                              Undo today
                            </button>
                            <button type="button" role="menuitem" className={pageStyles.menuItem} disabled={!accountBook || currentPage === 0} onClick={() => { setMoreOpen(false); void resetProgress(); }}>
                              Reset progress
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className={cn(pageStyles.menuItem, pageStyles.menuItemDanger)}
                              disabled={deleteBook.isPending}
                              onClick={() => { setMoreOpen(false); void deleteCurrentBook(); }}
                            >
                              Delete book
                            </button>
                          </div>
                        ) : null}
                      </div>
                      {pdfStatus ? (
                        <span role="status" className="w-full text-sm text-muted-foreground">{pdfStatus}</span>
                      ) : null}
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {hasPdf
                      ? "Opens your book — progress saves automatically as you read."
                      : "Logs today's session and moves your bookmark forward."}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Log today’s reading — logging behavior unchanged (owner consent). */}
          <Card className="border-border bg-card">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="font-[var(--font-newsreader)] text-2xl">Log today&apos;s reading</CardTitle>
                <CardDescription>Move the page forward or add minutes to log the session.</CardDescription>
              </div>
              <span
                className="rounded-full px-3 py-1 text-xs font-medium"
                style={
                  todayCheckIn
                    ? { backgroundColor: "#dceadf", color: "#1f4f37" }
                    : { backgroundColor: "#f6ecd2", color: "#7a5510" }
                }
              >
                {todayCheckIn ? "Logged today" : "Not logged yet today"}
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {parsedRule.kind === "minutes" ? (
                <div className="flex flex-wrap items-center gap-3 rounded-lg bg-[var(--accent-wash)] p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-2xl font-[500] tabular-nums" role="timer">
                      {formatTimer(timerSeconds)}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        of {parsedRule.amount} min target
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {timerRunning
                        ? "Counting while this tab is visible — a session logs automatically when the target is reached."
                        : "Start the timer, then read here or in the PDF reader. Page progress still tracks automatically in the reader."}
                    </p>
                    <div className={cn(styles.barTrack, "mt-2 max-w-64")} aria-hidden="true">
                      <div
                        className={styles.barFill}
                        style={{ width: `${Math.min(100, Math.round((timerSeconds / (parsedRule.amount * 60)) * 100))}%` }}
                      />
                    </div>
                    {todaySessionMinutes >= parsedRule.amount ? (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-green-700 dark:text-green-400">
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        {parsedRule.amount} min logged today{book.habitId ? " — linked habit checked in" : ""}.
                      </p>
                    ) : loggedTimerMinutes > 0 ? (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {loggedTimerMinutes} min logged from the timer — {Math.max(0, parsedRule.amount - todaySessionMinutes)} more min to reach today&apos;s target.
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-muted-foreground">Not logged yet today.</p>
                    )}
                  </div>
                  {timerRunning ? (
                    <Button size="sm" variant="outline" onClick={pauseTimer}>
                      Pause
                    </Button>
                  ) : (
                    <Button size="sm" onClick={startTimer}>
                      Start timer
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={Math.floor(timerSeconds / 60) <= loggedTimerMinutes}
                    onClick={() => void logElapsedMinutes()}
                  >
                    Log minutes
                  </Button>
                  <Button size="xs" variant="ghost" disabled={timerSeconds === 0 && !timerRunning} onClick={resetTimer}>
                    Reset
                  </Button>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="min-w-0 text-xs font-medium text-muted-foreground">
                  Stopped on page
                  <Input
                    className="mt-1 h-8 text-sm"
                    inputMode="numeric"
                    min={currentPage}
                    max={totalPages}
                    type="number"
                    value={pageInput}
                    onChange={(event) => setPageInput(event.target.value)}
                    aria-label="Page you stopped on"
                  />
                  <span className="mt-1 block font-normal [overflow-wrap:anywhere]">
                    {parsedRule.kind === "pages"
                      ? "Updates automatically from the PDF reader — type a higher page only for paper books."
                      : "Tracks from the reader; the timer above logs minutes automatically."}
                  </span>
                </label>
                <label className="min-w-0 text-xs font-medium text-muted-foreground">
                  Minutes read (optional)
                  <Input
                    className="mt-1 h-8 text-sm"
                    inputMode="numeric"
                    min={0}
                    type="number"
                    value={minutesInput}
                    onChange={(event) => setMinutesInput(event.target.value)}
                    aria-label="Minutes read"
                  />
                </label>
                <label className="min-w-0 text-xs font-medium text-muted-foreground">
                  Session note (optional)
                  <Input
                    className="mt-1 h-8 text-sm"
                    value={sessionNote}
                    onChange={(event) => setSessionNote(event.target.value)}
                    placeholder="What stood out?"
                    aria-label="Session note"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  {parsedRule.kind === "minutes"
                    ? "The timer above also logs minutes automatically."
                    : "Page progress updates automatically from the PDF reader."}
                </p>
                <Button onClick={() => void saveProgress()}>
                  Log session
                </Button>
              </div>

              {feedback ? (
                <p role="status" className="text-xs text-muted-foreground">
                  {feedback}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="font-[var(--font-newsreader)] text-2xl">Daily reading rule</CardTitle>
              <CardDescription>What counts as a qualifying reading day.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <CompletionRuleControls
                key={`${accountBook?.id ?? "none"}:${completionRule}`}
                rule={completionRule}
                disabled={!accountBook || updateBook.isPending}
                onChange={(rule) => void changeCompletionRule(rule)}
              />
              <div className="border-t border-border pt-3">
                <p className="text-xs font-medium text-muted-foreground">Linked habit</p>
                <Select
                  value={accountBook?.habitId ?? "none"}
                  onValueChange={(value) => void linkHabit(value)}
                  disabled={!accountBook || updateBook.isPending}
                >
                  <SelectTrigger className="mt-1.5 w-full" aria-label="Linked habit for this book">
                    <SelectValue placeholder="No linked habit" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No linked habit</SelectItem>
                    {accountBook?.habitId && !habitOptions.some((habit) => habit.id === accountBook.habitId) ? (
                      <SelectItem value={accountBook.habitId}>Linked habit (unavailable)</SelectItem>
                    ) : null}
                    {habitOptions.map((habit) => (
                      <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Sessions that meet the rule log a check-in on this habit.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className={cn("border-border bg-card", pageStyles.paceCard)}>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="font-[var(--font-newsreader)] text-2xl">Finish-by pace</CardTitle>
                <span className="rounded-full px-2.5 py-1 text-[10px] font-semibold" style={{ backgroundColor: "#f6ecd2", color: "#7a5510" }}>
                  New
                </span>
              </div>
              <CardDescription>
                {pagesRemaining} pages left. If you read each day:
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {paceRows.map((row) => (
                <div key={row.label} className={pageStyles.paceRow}>
                  <span>
                    <strong>{row.label.split(" · ")[0]}</strong>
                    {row.label.includes("·") ? <span className="text-muted-foreground"> · {row.label.split(" · ")[1]}</span> : null}
                  </span>
                  <strong className="tabular-nums">{row.finish}</strong>
                </div>
              ))}
            </CardContent>
          </Card>

        </div>

        <aside className="space-y-6" aria-label="Shelf, rule and pace">
          <Card className="border-border bg-card">
            <CardHeader>
              <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Your collection · {String(accountBooks.length).padStart(2, "0")} books
              </p>
              <CardTitle className="mt-1 font-[var(--font-newsreader)] text-2xl">On the shelf</CardTitle>
              <CardDescription>Pick up where you left off.</CardDescription>
              <div className="relative mt-3">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  className="h-8 w-full pl-8 text-sm"
                  value={shelfQuery}
                  onChange={(event) => setShelfQuery(event.target.value)}
                  placeholder="Find a book"
                  aria-label="Find a book"
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter books">
                {(
                  [
                    ["all", `All ${accountBooks.length}`],
                    ["reading", `Reading ${startedCount}`],
                    ["not-started", `Not started ${accountBooks.length - startedCount}`],
                  ] as const
                ).map(([value, pillLabel]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={shelfFilter === value}
                    className={cn(pageStyles.filterPill, shelfFilter === value && pageStyles.filterPillActive)}
                    onClick={() => setShelfFilter(value)}
                  >
                    {pillLabel}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {visibleBooks.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  {shelfQuery.trim() || shelfFilter !== "all"
                    ? `No books match “${shelfQuery.trim()}”.`
                    : "No books on the shelf yet — upload a PDF or add one below."}
                </p>
              ) : (
                <div className="space-y-2">
                  {visibleBooks.map((entry) => {
                    const entryPage = entry.id === accountBook.id ? currentPage : entry.currentPage;
                    return (
                      <ShelfRow
                        key={entry.id}
                        bookId={entry.id}
                        coverImageUrl={entry.coverImageUrl}
                        coverUploadedAt={entry.coverUploadedAt}
                        title={entry.title}
                        author={entry.author}
                        selected={entry.id === accountBook.id}
                        pagesLabel={`${entryPage} / ${entry.totalPages} pages`}
                        percent={entry.totalPages > 0 ? Math.min(1, entryPage / entry.totalPages) : 0}
                        onSelect={() => void openBook(entry.id)}
                      />
                    );
                  })}
                  <div className={bookStyles.shelfPlank} aria-hidden="true" />
                </div>
              )}
              <div className="space-y-2">
                <input
                  ref={pdfCreateInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  aria-label="Upload a new PDF book"
                  onChange={(event) => void onPdfFileCreate(event)}
                />
                <Button className="w-full" onClick={() => pdfCreateInputRef.current?.click()} disabled={createBook.isPending}>
                  <Upload className="size-4" aria-hidden="true" /> Upload PDF book
                </Button>
                <p className="text-center text-xs text-muted-foreground">Creates a book from the PDF and opens it in the reader.</p>
                <Button variant="outline" className="w-full" aria-expanded={manualOpen} onClick={() => setManualOpen((open) => !open)}>
                  Add a paper book manually
                </Button>
              </div>
              {manualOpen ? (
                <div className="space-y-2 border-t border-border pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="col-span-2 text-xs font-medium text-muted-foreground">
                      Title
                      <Input className="mt-1 h-8 text-sm" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="Book title" aria-label="New book title" />
                    </label>
                    <label className="col-span-2 text-xs font-medium text-muted-foreground">
                      Author
                      <Input className="mt-1 h-8 text-sm" value={newBookAuthor} onChange={(event) => setNewBookAuthor(event.target.value)} placeholder="Author (optional)" aria-label="New book author" />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Total pages
                      <Input className="mt-1 h-8 text-sm" inputMode="numeric" type="number" min={1} value={newBookPages} onChange={(event) => setNewBookPages(event.target.value)} aria-label="New book total pages" />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Current page
                      <Input className="mt-1 h-8 text-sm" inputMode="numeric" type="number" min={0} value={newBookCurrent} onChange={(event) => setNewBookCurrent(event.target.value)} aria-label="New book current page" />
                    </label>
                    <label className="col-span-2 text-xs font-medium text-muted-foreground">
                      Link to habit (optional)
                      <Select value={newBookHabitId} onValueChange={setNewBookHabitId}>
                        <SelectTrigger className="mt-1 w-full" aria-label="Link new book to habit">
                          <SelectValue placeholder="No linked habit" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No linked habit</SelectItem>
                          {habitOptions.map((habit) => (
                            <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void createManualBook()} disabled={createBook.isPending}>
                    <Plus className="size-4" aria-hidden="true" /> Add book manually
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

        </aside>
      </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Reading log</CardTitle>
                <CardDescription>Dated sessions for this book.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {sessions.length === 0 ? (
                  <div className={styles.empty}>No reading sessions yet.</div>
                ) : (
                  [...sessions]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((session) => (
                      <div className={styles.statusRow} key={session.id}>
                        <div>
                          <p className={styles.statusLabel}>
                            Pages {session.startPage} → {session.endPage}
                          </p>
                          <p className={styles.statusHint}>
                            {new Date(`${session.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}
                            {session.minutes ? ` · ${session.minutes} min` : ` · ${session.pagesRead} pages`}
                            {session.note ? ` · ${session.note}` : ""}
                          </p>
                        </div>
                      </div>
                    ))
                )}
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>Private notes</CardTitle>
                <CardDescription>Optionally attached to a page.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {notes.length === 0 ? (
                  <div className={styles.empty}>No private notes yet.</div>
                ) : (
                  notes.map((note) => (
                    <div className={styles.statusRow} key={note.id}>
                      <div>
                        <p className={styles.statusLabel}>{note.body}</p>
                        <p className={styles.statusHint}>
                          {note.date}
                          {note.page ? ` · p. ${note.page}` : ""}
                        </p>
                      </div>
                    </div>
                  ))
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="min-w-0 flex-1"
                    value={noteBody}
                    onChange={(event) => setNoteBody(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") addNote();
                    }}
                    placeholder="Add a private note"
                    aria-label="Private reading note"
                  />
                  <Input
                    className="w-24"
                    inputMode="numeric"
                    min={1}
                    max={totalPages}
                    type="number"
                    value={notePage}
                    onChange={(event) => setNotePage(event.target.value)}
                    placeholder="Page"
                    aria-label="Page for this note (optional)"
                  />
                  <Button size="icon" aria-label="Add note" onClick={addNote}>
                    <Plus className="size-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
      </div>

      <MobileBottomSheet
        open={logSheetOpen}
        onOpenChange={setLogSheetOpen}
        title="Log today's reading"
        description="Log pages and minutes for today"
        footer={
          <button
            type="button"
            onClick={() => void handleMobileLogSession()}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308]"
          >
            Log session
          </button>
        }
      >
        <div className="space-y-4 pb-1">
          {parsedRule.kind === "minutes" ? (
            <div className="space-y-2.5 rounded-xl bg-[var(--accent-wash)] p-3">
              <p className="text-lg font-medium tabular-nums" role="timer">
                {formatTimer(timerSeconds)}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  of {parsedRule.amount} min target
                </span>
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-[#F2C744]"
                  style={{ width: `${Math.min(100, Math.round((timerSeconds / (parsedRule.amount * 60)) * 100))}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {timerRunning ? (
                  <button
                    type="button"
                    onClick={pauseTimer}
                    className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-medium"
                  >
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startTimer}
                    className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-medium"
                  >
                    Start timer
                  </button>
                )}
                <button
                  type="button"
                  disabled={Math.floor(timerSeconds / 60) <= loggedTimerMinutes}
                  onClick={() => void logElapsedMinutes()}
                  className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-medium disabled:opacity-50"
                >
                  Log minutes
                </button>
                <button
                  type="button"
                  disabled={timerSeconds === 0 && !timerRunning}
                  onClick={resetTimer}
                  className="min-h-11 rounded-xl px-3 text-sm font-medium text-muted-foreground disabled:opacity-50"
                >
                  Reset
                </button>
              </div>
            </div>
          ) : null}

          <label className="block text-xs font-medium text-muted-foreground">
            Stopped on page
            <Input
              className="mt-1 h-11 text-sm"
              inputMode="numeric"
              min={currentPage}
              max={totalPages}
              type="number"
              value={pageInput}
              onChange={(event) => setPageInput(event.target.value)}
              aria-label="Page you stopped on"
            />
          </label>
          <label className="block text-xs font-medium text-muted-foreground">
            Minutes read (optional)
            <Input
              className="mt-1 h-11 text-sm"
              inputMode="numeric"
              min={0}
              type="number"
              value={minutesInput}
              onChange={(event) => setMinutesInput(event.target.value)}
              aria-label="Minutes read"
            />
          </label>
          <label className="block text-xs font-medium text-muted-foreground">
            Session note (optional)
            <Input
              className="mt-1 h-11 text-sm"
              value={sessionNote}
              onChange={(event) => setSessionNote(event.target.value)}
              placeholder="What stood out?"
              aria-label="Session note"
            />
          </label>
          {feedback ? (
            <p role="status" className="text-xs text-muted-foreground">{feedback}</p>
          ) : null}
        </div>
      </MobileBottomSheet>

      <MobileBottomSheet
        open={mobileActionsOpen}
        onOpenChange={setMobileActionsOpen}
        title="Book actions"
        description={`Actions for ${book.title}`}
      >
        <div className="space-y-1 pb-1">
          <button
            type="button"
            onClick={() => {
              setMobileActionsOpen(false);
              mobilePdfInputRef.current?.click();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium hover:bg-muted"
          >
            <Upload className="size-4" aria-hidden="true" />
            {hasPdf ? "Replace PDF" : "Upload PDF"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileActionsOpen(false);
              mobileCoverInputRef.current?.click();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium hover:bg-muted"
          >
            <ImagePlus className="size-4" aria-hidden="true" />
            Upload cover
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileActionsOpen(false);
              setMobileRuleOpen(true);
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium hover:bg-muted"
          >
            Daily reading rule &amp; linked habit
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileActionsOpen(false);
              void undoTodaysSession();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium hover:bg-muted"
          >
            Undo today
          </button>
          <button
            type="button"
            disabled={!accountBook || currentPage === 0}
            onClick={() => {
              setMobileActionsOpen(false);
              void resetProgress();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            Reset progress
          </button>
          <button
            type="button"
            disabled={deleteBook.isPending}
            onClick={() => {
              setMobileActionsOpen(false);
              void deleteCurrentBook();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium text-destructive hover:bg-muted disabled:opacity-50"
          >
            Delete book
          </button>
        </div>
      </MobileBottomSheet>

      <MobileBottomSheet
        open={mobileRuleOpen}
        onOpenChange={setMobileRuleOpen}
        title="Daily reading rule"
        description="What counts as a qualifying reading day"
      >
        <div className="space-y-4 pb-2">
          <CompletionRuleControls
            key={`${accountBook?.id ?? "none"}:${completionRule}`}
            rule={completionRule}
            disabled={!accountBook || updateBook.isPending}
            onChange={(rule) => void changeCompletionRule(rule)}
          />
          <div className="border-t border-border pt-3">
            <p className="text-xs font-medium text-muted-foreground">Linked habit</p>
            <Select
              value={accountBook?.habitId ?? "none"}
              onValueChange={(value) => void linkHabit(value)}
              disabled={!accountBook || updateBook.isPending}
            >
              <SelectTrigger className="mt-1.5 w-full" aria-label="Linked habit for this book">
                <SelectValue placeholder="No linked habit" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No linked habit</SelectItem>
                {accountBook?.habitId && !habitOptions.some((habit) => habit.id === accountBook.habitId) ? (
                  <SelectItem value={accountBook.habitId}>Linked habit (unavailable)</SelectItem>
                ) : null}
                {habitOptions.map((habit) => (
                  <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Sessions that meet the rule log a check-in on this habit.
            </p>
          </div>
        </div>
      </MobileBottomSheet>

      <MobileBottomSheet
        open={shelfSheetOpen}
        onOpenChange={setShelfSheetOpen}
        title="On the shelf"
        description="Your books"
      >
        <div className="space-y-4 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              className="h-11 w-full pl-9 text-sm"
              value={shelfQuery}
              onChange={(event) => setShelfQuery(event.target.value)}
              placeholder="Find a book"
              aria-label="Find a book"
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter books">
            {(
              [
                ["all", "All"],
                ["reading", "Reading"],
                ["not-started", "Not started"],
              ] as const
            ).map(([value, pillLabel]) => (
              <button
                key={value}
                type="button"
                aria-pressed={shelfFilter === value}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm font-medium",
                  shelfFilter === value
                    ? "border-transparent bg-[#1C1B18] text-white dark:bg-[#F5F1E8] dark:text-[#1C1B18]"
                    : "border-border bg-card text-foreground",
                )}
                onClick={() => setShelfFilter(value)}
              >
                {pillLabel}
              </button>
            ))}
          </div>
          {visibleBooks.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {shelfQuery.trim() || shelfFilter !== "all"
                ? `No books match “${shelfQuery.trim()}”.`
                : "No books on the shelf yet — upload a PDF or add one below."}
            </p>
          ) : (
            <div className="space-y-2">
              {visibleBooks.map((entry) => {
                const entryPage = entry.id === accountBook.id ? currentPage : entry.currentPage;
                return (
                  <ShelfRow
                    key={entry.id}
                    bookId={entry.id}
                    coverImageUrl={entry.coverImageUrl}
                    coverUploadedAt={entry.coverUploadedAt}
                    title={entry.title}
                    author={entry.author}
                    selected={entry.id === accountBook.id}
                    pagesLabel={`${entryPage} / ${entry.totalPages} pages`}
                    percent={entry.totalPages > 0 ? Math.min(1, entryPage / entry.totalPages) : 0}
                    onSelect={() => {
                      setShelfSheetOpen(false);
                      void openBook(entry.id);
                    }}
                  />
                );
              })}
            </div>
          )}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setShelfSheetOpen(false);
                mobilePdfCreateInputRef.current?.click();
              }}
              disabled={createBook.isPending}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] disabled:opacity-60"
            >
              <Upload className="size-4" aria-hidden="true" /> Upload PDF book
            </button>
            <button
              type="button"
              aria-expanded={manualOpen}
              onClick={() => setManualOpen((open) => !open)}
              className="flex min-h-11 w-full items-center justify-center rounded-xl border border-border px-4 text-sm font-medium"
            >
              Add a paper book manually
            </button>
          </div>
          {manualOpen ? (
            <div className="space-y-3 border-t border-border pt-3">
              <label className="block text-xs font-medium text-muted-foreground">
                Title
                <Input className="mt-1 h-11 text-sm" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="Book title" aria-label="New book title" />
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                Author
                <Input className="mt-1 h-11 text-sm" value={newBookAuthor} onChange={(event) => setNewBookAuthor(event.target.value)} placeholder="Author (optional)" aria-label="New book author" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-muted-foreground">
                  Total pages
                  <Input className="mt-1 h-11 text-sm" inputMode="numeric" type="number" min={1} value={newBookPages} onChange={(event) => setNewBookPages(event.target.value)} aria-label="New book total pages" />
                </label>
                <label className="block text-xs font-medium text-muted-foreground">
                  Current page
                  <Input className="mt-1 h-11 text-sm" inputMode="numeric" type="number" min={0} value={newBookCurrent} onChange={(event) => setNewBookCurrent(event.target.value)} aria-label="New book current page" />
                </label>
              </div>
              <label className="block text-xs font-medium text-muted-foreground">
                Link to habit (optional)
                <Select value={newBookHabitId} onValueChange={setNewBookHabitId}>
                  <SelectTrigger className="mt-1 w-full" aria-label="Link new book to habit">
                    <SelectValue placeholder="No linked habit" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No linked habit</SelectItem>
                    {habitOptions.map((habit) => (
                      <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <button
                type="button"
                onClick={() => void createManualBook()}
                disabled={createBook.isPending}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-medium disabled:opacity-60"
              >
                <Plus className="size-4" aria-hidden="true" /> Add book manually
              </button>
            </div>
          ) : null}

          <div className="space-y-2 border-t border-border pt-3">
            <button
              type="button"
              aria-expanded={shelfLogOpen}
              onClick={() => setShelfLogOpen((open) => !open)}
              className="flex min-h-11 w-full items-center justify-between text-left text-sm font-semibold"
            >
              Reading log
              <ChevronDown className={cn("size-4 transition-transform", shelfLogOpen && "rotate-180")} aria-hidden="true" />
            </button>
            {shelfLogOpen ? (
              sessions.length === 0 ? (
                <div className={styles.empty}>No reading sessions yet.</div>
              ) : (
                <div className="space-y-2">
                  {[...sessions]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((session) => (
                      <div className={styles.statusRow} key={session.id}>
                        <div>
                          <p className={styles.statusLabel}>
                            Pages {session.startPage} → {session.endPage}
                          </p>
                          <p className={styles.statusHint}>
                            {new Date(`${session.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}
                            {session.minutes ? ` · ${session.minutes} min` : ` · ${session.pagesRead} pages`}
                            {session.note ? ` · ${session.note}` : ""}
                          </p>
                        </div>
                      </div>
                    ))}
                </div>
              )
            ) : null}
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <button
              type="button"
              aria-expanded={shelfNotesOpen}
              onClick={() => setShelfNotesOpen((open) => !open)}
              className="flex min-h-11 w-full items-center justify-between text-left text-sm font-semibold"
            >
              Private notes
              <ChevronDown className={cn("size-4 transition-transform", shelfNotesOpen && "rotate-180")} aria-hidden="true" />
            </button>
            {shelfNotesOpen ? (
              <div className="space-y-2">
                {notes.length === 0 ? (
                  <div className={styles.empty}>No private notes yet.</div>
                ) : (
                  notes.map((note) => (
                    <div className={styles.statusRow} key={note.id}>
                      <div>
                        <p className={styles.statusLabel}>{note.body}</p>
                        <p className={styles.statusHint}>
                          {note.date}
                          {note.page ? ` · p. ${note.page}` : ""}
                        </p>
                      </div>
                    </div>
                  ))
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="h-11 min-w-0 flex-1"
                    value={noteBody}
                    onChange={(event) => setNoteBody(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") addNote();
                    }}
                    placeholder="Add a private note"
                    aria-label="Private reading note"
                  />
                  <Input
                    className="h-11 w-24"
                    inputMode="numeric"
                    min={1}
                    max={totalPages}
                    type="number"
                    value={notePage}
                    onChange={(event) => setNotePage(event.target.value)}
                    placeholder="Page"
                    aria-label="Page for this note (optional)"
                  />
                  <Button size="icon" aria-label="Add note" onClick={addNote}>
                    <Plus className="size-4" />
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </MobileBottomSheet>

      {closeSummary ? (
        <ReaderCloseSheet
          key={`${closeSummary.bookId}:${closeSummary.startPage}:${closeSummary.endPage}:${closeSummary.activeSeconds}`}
          open={closeSheetOpen}
          summary={closeSummary}
          ruleKind={parsedRule.kind}
          ruleAmount={parsedRule.amount}
          todayCurrent={parsedRule.kind === "minutes" ? todaySessionMinutes : todaySessionPages}
          onLog={handleSessionCloseLog}
          onDismiss={() => {
            setCloseSheetOpen(false);
            setCloseSummary(null);
          }}
        />
      ) : null}

      <Dialog open={readerOpen} onOpenChange={setReaderOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[95dvh] w-full max-w-[95vw] flex-col p-0 sm:w-[95vw] sm:max-w-[95vw] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-screen max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0 max-md:p-0"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Read {book?.title ?? "book"}</DialogTitle>
          </DialogHeader>
          {accountBook ? (
            <PdfReader
              // Remount per book and resume from this book's server page:
              // local reading state can still hold the previous book's
              // page in the first tick after switching/creating.
              key={accountBook.id}
              bookId={accountBook.id}
              title={accountBook.title}
              storedCurrentPage={accountBook.currentPage}
              onProgress={handleReaderProgress}
              onClose={handleReaderClosed}
              ruleKind={parsedRule.kind}
              ruleAmount={parsedRule.amount}
              todayBase={parsedRule.kind === "minutes" ? todaySessionMinutes : todaySessionPages}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
