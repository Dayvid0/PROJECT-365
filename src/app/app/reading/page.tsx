"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BookOpen, ImagePlus, Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import styles from "@/components/dashboard/dashboard-new-concept.module.css";
import { formatPercent } from "@/domain/calculations";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useCreateReadingBook, useCreateReadingNote, useDeleteReadingSession, useReadingBooks, useUpdateReadingBook, useUpsertReadingSession } from "@/lib/hooks/use-reading";
import { PdfReader, type ReaderProgressDelta } from "@/components/reading/pdf-reader";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { pickImageForCategory } from "@/lib/image-library";
import { hasBookFile, putBookFile } from "@/lib/reading/pdf-store";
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

interface DemoBook {
  id: string;
  habitId: string;
  title: string;
  author: string;
  totalPages: number;
  startPage: number;
  sessions: ReadingSession[];
  notes: ReadingNote[];
}

interface LinkedCheckIn {
  habitId: string;
  date: string;
  status: number;
  pagesRead: number;
  minutes: number;
  rule: CompletionRule;
}

type CompletionRule = "page-1" | "page-10" | "minutes-15";

interface PersistedReadingState {
  version: 1;
  bookId: string;
  currentPage: number;
  sessions: ReadingSession[];
  notes: ReadingNote[];
  linkedCheckIns: Record<string, LinkedCheckIn>;
  completionRule: CompletionRule;
}

const STORAGE_KEY = "daymark:reading-preview:v1";

/** One linked check-in per habit and date, matching the shared completion contract. */
function linkKey(habitId: string, date: string): string {
  return `${habitId}:${date}`;
}

const DEMO_BOOKS: DemoBook[] = [
  {
    id: "book-1",
    habitId: "reading-1",
    title: "The Design of Everyday Things",
    author: "Don Norman",
    totalPages: 256,
    startPage: 61,
    sessions: [
      {
        id: "s-2026-11-18",
        date: "2026-11-18",
        startPage: 41,
        endPage: 60,
        pagesRead: 19,
        minutes: 25,
        note: "Chapter 3 — affordances.",
      },
      {
        id: "s-2026-11-25",
        date: "2026-11-25",
        startPage: 60,
        endPage: 61,
        pagesRead: 1,
        minutes: 5,
        note: null,
      },
    ],
    notes: [{ id: "n1", date: "2026-11-20", page: 47, body: "Good shelves beat good bins." }],
  },
];

function localDayKey(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function ruleLabel(rule: CompletionRule): string {
  if (rule === "page-1") return "1 page";
  if (rule === "page-10") return "10 pages";
  return "15 min";
}

function ruleMet(rule: CompletionRule, pagesRead: number, minutes: number): boolean {
  if (rule === "page-1") return pagesRead >= 1;
  if (rule === "page-10") return pagesRead >= 10;
  return minutes >= 15;
}

function readPersistedState(book: DemoBook | null): PersistedReadingState | null {
  if (!book || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedReadingState> | null;
    if (!parsed || parsed.version !== 1 || parsed.bookId !== book.id) return null;

    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : book.sessions;
    const notes = Array.isArray(parsed.notes) ? parsed.notes : book.notes;
    const linkedCheckIns =
      parsed.linkedCheckIns && typeof parsed.linkedCheckIns === "object"
        ? parsed.linkedCheckIns
        : {};
    const currentPage =
      typeof parsed.currentPage === "number"
        ? Math.min(book.totalPages, Math.max(book.startPage, parsed.currentPage))
        : book.startPage;
    const completionRule: CompletionRule =
      parsed.completionRule === "page-1" || parsed.completionRule === "minutes-15"
        ? parsed.completionRule
        : "page-10";

    return {
      version: 1,
      bookId: book.id,
      currentPage,
      sessions,
      notes,
      linkedCheckIns,
      completionRule,
    };
  } catch {
    return null;
  }
}

interface ReadingState {
  sessions: ReadingSession[];
  notes: ReadingNote[];
  currentPage: number;
  linkedCheckIns: Record<string, LinkedCheckIn>;
  completionRule: CompletionRule;
}

function initialReadingState(book: DemoBook | null): ReadingState {
  const stored = readPersistedState(book);
  if (stored) {
    return {
      sessions: stored.sessions,
      notes: stored.notes,
      currentPage: stored.currentPage,
      linkedCheckIns: stored.linkedCheckIns,
      completionRule: stored.completionRule,
    };
  }
  return {
    sessions: book?.sessions ?? [],
    notes: book?.notes ?? [],
    currentPage: book?.startPage ?? 0,
    linkedCheckIns: {},
    completionRule: "page-10",
  };
}

// Stable no-op subscription for mount detection: server and hydration render
// false, then the client renders true, so locally saved state never causes a
// hydration mismatch.
const subscribeNoop = () => () => {};

export default function ReadingHubPreviewPage() {
  const demoBook = DEMO_BOOKS[0] ?? null;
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
  const createNote = useCreateReadingNote(userId);
  const accountBooks = booksQuery.data?.books ?? [];
  const accountBook = accountBooks.find((candidate) => candidate.id === selectedBookId) ?? accountBooks[0] ?? null;
  const book = accountBook
    ? {
        id: accountBook.id,
        habitId: accountBook.habitId ?? "reading-account",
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

  const [reading, setReading] = useState<ReadingState>(() => initialReadingState(demoBook));
  const { sessions, notes, currentPage, linkedCheckIns, completionRule } = reading;
  const [pageInput, setPageInput] = useState(() => String(reading.currentPage));
  const [minutesInput, setMinutesInput] = useState("");
  const [sessionNote, setSessionNote] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [notePage, setNotePage] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [hasPdf, setHasPdf] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const pdfCreateInputRef = useRef<HTMLInputElement>(null);
  const readerRemainderRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    if (!accountBook) return;
    hasBookFile(accountBook.id).then((found) => { if (!cancelled) setHasPdf(found); }).catch(() => {});
    return () => { cancelled = true; };
  }, [accountBook]);

  useEffect(() => {
    return () => {
      if (coverPreview) URL.revokeObjectURL(coverPreview);
    };
  }, [coverPreview]);

  const syncedBookId = useRef<string | null>(null);
  useEffect(() => {
    if (!accountBook) return;
    if (syncedBookId.current === accountBook.id && reading.currentPage === accountBook.currentPage) return;
    syncedBookId.current = accountBook.id;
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
  }, [accountBook, reading.currentPage]);

  // Persist demo-only state locally when no account-backed book is active.
  useEffect(() => {
    if (!demoBook || accountBook) return;
    const payload: PersistedReadingState = {
      version: 1,
      bookId: demoBook.id,
      currentPage: reading.currentPage,
      sessions: reading.sessions,
      notes: reading.notes,
      linkedCheckIns: reading.linkedCheckIns,
      completionRule: reading.completionRule,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage may be unavailable (private mode); in-memory state still works.
    }
  }, [demoBook, accountBook, reading]);

  const todayKey = localDayKey();
  const totalPages = book?.totalPages ?? 0;
  const pagesRemaining = Math.max(0, totalPages - currentPage);
  const percent = totalPages > 0 ? Math.min(1, currentPage / totalPages) : 0;
  const todayCheckIn = book ? linkedCheckIns[linkKey(book.habitId, todayKey)] ?? null : null;

  const persistSession = async (nextSession: ReadingSession): Promise<boolean> => {
    if (!book) return false;
    const date = nextSession.date;
    const didQualify = ruleMet(completionRule, nextSession.pagesRead, nextSession.minutes);
    setReading((current) => ({
      ...current,
      currentPage: Math.max(current.currentPage, nextSession.endPage),
      sessions: current.sessions.some((session) => session.date === date)
        ? current.sessions.map((session) => (session.date === date ? nextSession : session))
        : [...current.sessions, nextSession],
      linkedCheckIns: didQualify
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

  const handleReaderProgress = (delta: ReaderProgressDelta) => {
    if (!book) return;
    const date = localDayKey();
    const previous = sessions.find((session) => session.date === date) ?? null;
    readerRemainderRef.current += delta.minutesDeltaSeconds;
    const wholeMinutes = Math.floor(readerRemainderRef.current / 60);
    readerRemainderRef.current -= wholeMinutes * 60;
    const nextSession: ReadingSession = {
      id: previous?.id ?? `s-${date}`,
      date,
      startPage: previous?.startPage ?? delta.burstStartPage,
      endPage: Math.max(previous?.endPage ?? delta.burstStartPage, delta.furthestPage),
      pagesRead: (previous?.pagesRead ?? 0) + delta.pagesReadDelta,
      minutes: (previous?.minutes ?? 0) + wholeMinutes,
      note: previous?.note ?? null,
    };
    void persistSession(nextSession);
  };

  const onPdfFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !accountBook) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setPdfStatus("That file is not a PDF.");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setPdfStatus("PDFs must be 50 MB or smaller on this device.");
      return;
    }
    setPdfStatus("Reading PDF…");
    try {
      const { GlobalWorkerOptions, getDocument } = await import("pdfjs-dist");
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const buffer = await file.arrayBuffer();
      const doc = await getDocument({ data: buffer.slice(0) }).promise;
      const pages = doc.numPages;
      await putBookFile(accountBook.id, file);
      // Never overwrite the user's title with PDF metadata (print-to-PDF
      // files often carry junk titles like "about:blank").
      await updateBook.mutateAsync({
        bookId: accountBook.id,
        patch: { totalPages: pages },
      });
      setHasPdf(true);
      setPdfStatus(`PDF attached — ${pages} pages. Open Read to start; progress tracks automatically.`);
    } catch {
      setPdfStatus("Could not read that PDF. Try another file.");
    }
  };

  const saveProgress = async () => {
    if (!book) return;
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isFinite(parsed)) {
      setFeedback("Enter the page you stopped on.");
      return;
    }
    const nextPage = Math.min(totalPages, Math.max(currentPage, parsed));
    const minutes = Math.max(0, Number.parseInt(minutesInput, 10) || 0);
    const pagesRead = Math.max(0, nextPage - currentPage);
    if (pagesRead === 0 && minutes === 0) {
      setFeedback("Move the page forward or add minutes to log this session.");
      return;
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
    if (!persisted) return;

    setPageInput(String(nextSession.endPage));
    setMinutesInput("");
    setSessionNote("");
    setFeedback(
      didQualify
        ? `Logged and linked${accountBook ? " to your account reading habit" : " to your reading habit"} — ${ruleLabel(completionRule)} rule met.`
        : `Logged. ${ruleLabel(completionRule)} not met yet, so no completion was recorded.`
    );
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
    if (file.size > 50 * 1024 * 1024) {
      setPdfStatus("PDFs must be 50 MB or smaller on this device.");
      return;
    }
    setPdfStatus("Reading PDF…");
    try {
      const { GlobalWorkerOptions, getDocument } = await import("pdfjs-dist");
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const buffer = await file.arrayBuffer();
      const doc = await getDocument({ data: buffer.slice(0) }).promise;
      const pages = doc.numPages;
      const meta = await doc.getMetadata().catch(() => null);
      const info = meta?.info as { Title?: string; Author?: string } | undefined;
      const metaTitle = info?.Title?.trim();
      const title = metaTitle && metaTitle !== "about:blank" ? metaTitle : file.name.replace(/\.pdf$/i, "");
      const author = info?.Author?.trim() || "Unknown author";
      const created = await createBook.mutateAsync({
        title,
        author,
        totalPages: pages,
        currentPage: 0,
        completionRule: "page-10",
        coverImageUrl: null,
      });
      const newBookId = created.book.id;
      await putBookFile(newBookId, file);
      setSelectedBookId(newBookId);
      setHasPdf(true);
      setPdfStatus(`"${title}" attached — ${pages} pages.`);
      setReaderOpen(true);
    } catch {
      setPdfStatus("Could not read that PDF. Try another file.");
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
        totalPages: pages,
        currentPage: Math.min(Math.max(0, current), pages),
        completionRule: "page-10",
        coverImageUrl: null,
      });
      setSelectedBookId(created.book.id);
      setPdfStatus(`"${title}" added to your bookshelf.`);
    } catch {
      setPdfStatus("Could not add that book. Try again.");
    }
  };

  if (!mounted) {
    return (
      <div className={styles.page}>
        <Card>
          <CardContent className="h-64 animate-pulse motion-reduce:animate-none" />
        </Card>
      </div>
    );
  }

  if (booksQuery.isPending) {
    return (
      <div className={styles.page}>
        <GrowSectionNav />
        <Card>
          <CardContent className="h-64 animate-pulse motion-reduce:animate-none" />
        </Card>
      </div>
    );
  }

  if (!accountBook) {
    return (
      <div className={styles.page}>
        <GrowSectionNav />
        <Card className="mt-6 border-border bg-card">
          <CardHeader>
            <CardTitle>Start reading</CardTitle>
            <CardDescription>
              Upload a PDF of the book you&rsquo;re reading — Daymark tracks your progress automatically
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
                <Input className="mt-1" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="Book title" aria-label="New book title" />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                Author
                <Input className="mt-1" value={newBookAuthor} onChange={(event) => setNewBookAuthor(event.target.value)} placeholder="Author (optional)" aria-label="New book author" />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                Total pages
                <Input className="mt-1" inputMode="numeric" type="number" min={1} value={newBookPages} onChange={(event) => setNewBookPages(event.target.value)} aria-label="New book total pages" />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                Current page
                <Input className="mt-1" inputMode="numeric" type="number" min={0} value={newBookCurrent} onChange={(event) => setNewBookCurrent(event.target.value)} aria-label="New book current page" />
              </label>
            </div>
            <Button variant="outline" onClick={() => void createManualBook()} disabled={createBook.isPending}>
              <Plus className="size-4" aria-hidden="true" /> Add book manually
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!book) return null;

  return (
    <div className={styles.page}>
      <GrowSectionNav />

      <div className={cn("mt-6 grid gap-6", "lg:grid-cols-[1fr_1.6fr]")}>
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle>Bookshelf</CardTitle>
            <CardDescription>Saved to your account. Qualifying sessions can sync to a linked reading habit log.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {accountBooks.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedBookId(entry.id)}
                aria-pressed={entry.id === accountBook.id}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-left",
                  entry.id === accountBook.id && "border-primary bg-primary/5",
                )}
              >
                <span className="flex items-center gap-3">
                  <BookOpen className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-semibold">{entry.title}</span>
                    <span className="block text-xs text-muted-foreground">{entry.author}</span>
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {entry.id === accountBook.id ? currentPage : entry.currentPage}/{entry.totalPages} pages
                </span>
              </button>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={pdfCreateInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                aria-label="Upload a new PDF book"
                onChange={(event) => void onPdfFileCreate(event)}
              />
              <Button variant="outline" size="sm" onClick={() => pdfCreateInputRef.current?.click()} disabled={createBook.isPending}>
                <Upload className="size-4" aria-hidden="true" /> Upload new PDF book
              </Button>
              <span className="text-xs text-muted-foreground">Creates a book from the PDF and opens it in the reader.</span>
            </div>
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-xs font-medium text-muted-foreground">Or add a paper book manually</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Title
                  <Input className="mt-1" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="Book title" aria-label="New book title" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  Author
                  <Input className="mt-1" value={newBookAuthor} onChange={(event) => setNewBookAuthor(event.target.value)} placeholder="Author (optional)" aria-label="New book author" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  Total pages
                  <Input className="mt-1" inputMode="numeric" type="number" min={1} value={newBookPages} onChange={(event) => setNewBookPages(event.target.value)} aria-label="New book total pages" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  Current page
                  <Input className="mt-1" inputMode="numeric" type="number" min={0} value={newBookCurrent} onChange={(event) => setNewBookCurrent(event.target.value)} aria-label="New book current page" />
                </label>
              </div>
              <Button variant="outline" size="sm" onClick={() => void createManualBook()} disabled={createBook.isPending}>
                <Plus className="size-4" aria-hidden="true" /> Add book manually
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle>{book.title}</CardTitle>
            <CardDescription>{book.author}</CardDescription>
            {accountBook ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  aria-label="Upload PDF for this book"
                  onChange={(event) => void onPdfFile(event)}
                />
                <Button variant="outline" onClick={() => pdfInputRef.current?.click()}>
                  <Upload className="size-4" aria-hidden="true" /> {hasPdf ? "Replace PDF" : "Upload PDF"}
                </Button>
                <Button disabled={!hasPdf} onClick={() => setReaderOpen(true)}>
                  <BookOpen className="size-4" aria-hidden="true" /> Read PDF
                </Button>
                {pdfStatus ? (
                  <span role="status" className="text-sm text-muted-foreground">{pdfStatus}</span>
                ) : null}
              </div>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-6 md:grid-cols-[9rem_1fr]">
              <div className="space-y-2">
                <div
                  className="relative aspect-[9/12] w-full max-w-[9rem] overflow-hidden rounded-lg border border-border bg-[var(--cream)] shadow-sm"
                >
                  {coverPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- demo-only local object URL preview; not a persisted asset.
                    <img src={coverPreview} alt={`Cover preview for ${book.title}`} className="h-full w-full object-cover" />
                  ) : (
                    <div className="absolute inset-0" aria-hidden="true">
                      {/* eslint-disable-next-line @next/next/no-img-element -- self-hosted library imagery */}
                      <img
                        src={accountBook?.coverImageUrl ?? pickImageForCategory("reading", { slot: book.id }).src}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-3 text-white">
                        <span className="font-[var(--font-newsreader)] text-base font-medium leading-tight">
                          {book.title}
                        </span>
                        <span className="text-[10px] opacity-80">{book.author}</span>
                      </div>
                    </div>
                  )}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                  <ImagePlus className="size-3" aria-hidden="true" />
                  <span>Preview cover</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      const url = URL.createObjectURL(file);
                      setCoverPreview((current) => {
                        if (current) URL.revokeObjectURL(current);
                        return url;
                      });
                      setFeedback("Cover preview updated locally. This demo does not upload or store images.");
                    }}
                  />
                </label>
              </div>
              <div className="space-y-3">
                <div>
                  <p className="text-3xl font-[500] font-[var(--font-newsreader)] tracking-[-0.04em]">
                    {currentPage}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    of {totalPages} pages · {formatPercent(percent)} complete
                  </p>
                </div>
                <div className={styles.barTrack} aria-hidden="true">
                  <div
                    className={styles.barFill}
                    style={{ width: `${Math.round(percent * 100)}%` }}
                  />
                </div>
                <p className="text-sm text-muted-foreground">{pagesRemaining} pages remaining</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={saveProgress}>
                    Continue reading
                  </Button>
                  <Button size="sm" variant="outline" onClick={undoTodaysSession}>
                    Undo today
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Logs today&apos;s session and moves your bookmark forward.
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className={styles.statusRow}>
                <div>
                  <p className={styles.statusLabel}>Completion rule</p>
                  <p className={styles.statusHint}>What counts as a qualifying reading day.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["page-1", "1 page"],
                      ["page-10", "10 pages"],
                      ["minutes-15", "15 min"],
                    ] as Array<[CompletionRule, string]>
                  ).map(([value, label]) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={completionRule === value ? "default" : "outline"}
                      onClick={() =>
                        setReading((current) => ({ ...current, completionRule: value }))
                      }
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className={styles.statusRow}>
                <div>
                  <p className={styles.statusLabel}>Linked check-in</p>
                  <p className={styles.statusHint}>
                    One check-in per habit and date; saved when a rule qualifies.
                  </p>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  {todayCheckIn
                    ? `Linked · ${ruleLabel(todayCheckIn.rule)} met`
                    : "Not linked yet"}
                </Badge>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-muted-foreground">
                Stopped on page
                <Input
                  className="mt-1"
                  inputMode="numeric"
                  min={currentPage}
                  max={totalPages}
                  type="number"
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value)}
                  aria-label="Page you stopped on"
                />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                Minutes read (optional)
                <Input
                  className="mt-1"
                  inputMode="numeric"
                  min={0}
                  type="number"
                  value={minutesInput}
                  onChange={(event) => setMinutesInput(event.target.value)}
                  aria-label="Minutes read"
                />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                Session note (optional)
                <Input
                  className="mt-1"
                  value={sessionNote}
                  onChange={(event) => setSessionNote(event.target.value)}
                  placeholder="What stood out?"
                  aria-label="Session note"
                />
              </label>
            </div>

            {feedback ? (
              <p role="status" className="text-xs text-muted-foreground">
                {feedback}
              </p>
            ) : null}

            <Dialog open={readerOpen} onOpenChange={setReaderOpen}>
              <DialogContent showCloseButton={false} className="flex h-[92vh] max-w-5xl flex-col p-0">
                <DialogHeader className="sr-only">
                  <DialogTitle>Read {book?.title ?? "book"}</DialogTitle>
                </DialogHeader>
                {accountBook ? (
                  <PdfReader
                    bookId={accountBook.id}
                    title={accountBook.title}
                    storedCurrentPage={reading.currentPage}
                    onProgress={handleReaderProgress}
                    onClose={() => setReaderOpen(false)}
                  />
                ) : null}
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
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
                        {session.startPage} → {session.endPage} pages · {session.date}
                      </p>
                      <p className={styles.statusHint}>
                        {session.pagesRead} pages
                        {session.minutes ? ` · ${session.minutes} min` : ""}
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
              <Button variant="outline" size="icon" aria-label="Add note" onClick={addNote}>
                <Plus className="size-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
