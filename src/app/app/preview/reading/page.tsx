"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import styles from "@/components/dashboard/dashboard-new-concept.module.css";
import { formatPercent } from "@/domain/calculations";
import { cn } from "@/lib/utils";

interface ReadingSession {
  id: string;
  date: string;
  startPage: number;
  endPage: number;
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
  currentPage: number;
  sessions: ReadingSession[];
  notes: ReadingNote[];
}

const DEMO_BOOKS: DemoBook[] = [
  {
    id: "book-1",
    habitId: "reading-1",
    title: "The Design of Everyday Things",
    author: "Don Norman",
    totalPages: 256,
    currentPage: 61,
    sessions: [
      { id: "s1", date: "2026-11-18", startPage: 41, endPage: 60, note: "Chapter 3 — affordances." },
      { id: "s2", date: "2026-11-25", startPage: 60, endPage: 61, note: null },
    ],
    notes: [
      { id: "n1", date: "2026-11-20", page: 47, body: "Good shelves beat good bins." },
    ],
  },
];

type CompletionRule = "page-1" | "page-10" | "minutes-15";

export default function ReadingHubPreviewPage() {
  const [book, setBook] = useState<DemoBook | null>(DEMO_BOOKS[0] ?? null);
  const [sessions, setSessions] = useState<ReadingSession[]>(DEMO_BOOKS[0]?.sessions ?? []);
  const [notes, setNotes] = useState<ReadingNote[]>(DEMO_BOOKS[0]?.notes ?? []);
  const [completionRule, setCompletionRule] = useState<CompletionRule>("page-10");
  const [linkedCheckIn, setLinkedCheckIn] = useState<{ habitId: string; date: string; status: number } | null>(null);

  const bookState = useMemo(
    () => book ?? DEMO_BOOKS[0] ?? null,
    [book]
  );
  const currentPage = bookState?.currentPage ?? 0;
  const totalPages = bookState?.totalPages ?? 0;
  const pagesRemaining = Math.max(0, totalPages - currentPage);
  const percent = totalPages > 0 ? Math.min(1, currentPage / totalPages) : 0;

  const saveProgress = () => {
    // Demo-only: updating the same session/page key keeps the linked check-in idempotent.
    const nextSession: ReadingSession = {
      id: `s-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      startPage: currentPage,
      endPage: currentPage,
      note: null,
    };
    const qualifies = completionRule === "page-1" ? currentPage >= 1 : completionRule === "page-10" ? currentPage >= 10 : true;
    setSessions((current) => [...current, nextSession]);
    setLinkedCheckIn({
      habitId: bookState?.habitId ?? "reading-1",
      date: nextSession.date,
      status: qualifies ? 1 : 0.5,
    });
  };

  if (!bookState) {
    return (
      <div className={styles.page}>
        <Button variant="outline" size="sm" asChild>
          <Link href="/app/preview">
            <ArrowLeft className="size-4" /> Back to preview
          </Link>
        </Button>
        <Card className="mt-6">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No book selected.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <Button variant="outline" size="sm" asChild>
        <Link href="/app/preview">
          <ArrowLeft className="size-4" /> Back to preview
        </Link>
      </Button>

      <div className={cn("mt-6 grid gap-6", "lg:grid-cols-[1fr_1.6fr]")}>
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle>Bookshelf</CardTitle>
            <CardDescription>Demo shelf — front-end preview state.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {DEMO_BOOKS.map((demo) => (
              <button
                key={demo.id}
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-left"
                onClick={() => {
                  setBook(demo);
                  setSessions(demo.sessions);
                  setNotes(demo.notes);
                }}
              >
                <span className="flex items-center gap-3">
                  <BookOpen className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-semibold">{demo.title}</span>
                    <span className="block text-xs text-muted-foreground">{demo.author}</span>
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {demo.currentPage}/{demo.totalPages} pages
                </span>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle>{bookState.title}</CardTitle>
            <CardDescription>{bookState.author}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-6 md:grid-cols-[9rem_1fr]">
              <div
                className="relative aspect-[9/12] w-full max-w-[9rem] overflow-hidden rounded-lg border border-border bg-muted"
                aria-hidden="true"
              >
                <div className="absolute inset-0 grid place-items-center bg-[var(--cream)] p-4 text-center">
                  <span className="font-[var(--font-newsreader)] text-lg font-medium leading-tight">
                    {bookState.title}
                  </span>
                </div>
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
                <div className={styles.barTrack}>
                  <div className={styles.barFill} style={{ width: `${Math.round(percent * 100)}%` }} />
                </div>
                <p className="text-sm text-muted-foreground">{pagesRemaining} pages remaining</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={saveProgress}>
                    Save progress
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setLinkedCheckIn(null)}>
                    Undo
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className={styles.statusRow}>
                <div>
                  <p className={styles.statusLabel}>Completion rule</p>
                  <p className={styles.statusHint}>What counts as a qualifying reading day.</p>
                </div>
                <div className="flex gap-2">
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
                      onClick={() => setCompletionRule(value)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className={styles.statusRow}>
                <div>
                  <p className={styles.statusLabel}>Linked check-in</p>
                  <p className={styles.statusHint}>Saved automatically when a rule qualifies.</p>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  {linkedCheckIn ? `Linked · ${linkedCheckIn.status}` : "Not linked yet"}
                </Badge>
              </div>
            </div>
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
              sessions.map((session) => (
                <div className={styles.statusRow} key={session.id}>
                  <div>
                    <p className={styles.statusLabel}>
                      {session.startPage} → {session.endPage} pages · {session.date}
                    </p>
                    <p className={styles.statusHint}>{session.note ?? "No note."}</p>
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
            <div className="flex items-center gap-2">
              <Input placeholder="Add a private note (optional page number)" aria-label="Private reading note" />
              <Button variant="outline" size="icon" aria-label="Add note">
                <Plus className="size-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
