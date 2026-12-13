"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useWorkspaceNavigation } from "@/components/providers/workspace-navigation";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCreateJournalEntry, useDeleteJournalEntry, useImportWeeklyJournal, useJournal, useUpdateJournalEntry } from "@/lib/hooks/use-journal";
import { useHabits, useUpdatePreferences } from "@/lib/hooks/use-workspace";
import { Switch } from "@/components/ui/switch";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { JOURNAL_FEELINGS, type JournalEntry, type JournalFeeling } from "@/domain/journal";
import { errorMessage } from "@/lib/api";
import { isDirtyJournal, journalEditor, type JournalFields } from "@/lib/journal-editor";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { PageHeader } from "@/components/ui/page-header";
import { useJournalBrowserExit } from "./use-journal-browser-exit";

function localDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseTags(v: string): string[] { return v.split(",").map(s => s.trim()).filter(Boolean); }

function fmtEntryDate(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(
    new Date(`${dateKey.slice(0, 10)}T12:00:00`)
  );
}

const JOURNAL_PROMPT = "What gave you energy today?";

function entryDateParts(dateKey: string): { month: string; day: number } {
  const d = new Date(`${dateKey.slice(0, 10)}T12:00:00`);
  return { month: d.toLocaleString(undefined, { month: "short" }).toUpperCase(), day: d.getDate() };
}

function journalDayStreak(dates: Iterable<string>): number {
  const set = new Set(dates);
  const cursor = new Date(`${localDate()}T12:00:00`);
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (!set.has(key(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (set.has(key(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export default function JournalPage() {
  const userId = useWorkspaceUserId();
  const navigation = useWorkspaceNavigation();
  const [q, setQ] = useState(() => navigation?.getJournalDraft()?.query ?? "");
  const [tag, setTag] = useState(() => navigation?.getJournalDraft()?.tag ?? "");
  const { data, isLoading, isError } = useJournal(userId, { q: q.trim() || undefined, tag: tag.trim() || undefined });
  const create = useCreateJournalEntry(userId);
  const update = useUpdateJournalEntry(userId);
  const { habits: journalHabits, user: profile } = useHabits(userId);
  const updatePreferences = useUpdatePreferences(userId);
  const linkedJournalHabitId = profile?.journalHabitId ?? null;
  const remove = useDeleteJournalEntry(userId);
  const importWeekly = useImportWeeklyJournal(userId);

  const [editor, setEditor] = useState(() => navigation?.getJournalDraft()?.editor ?? journalEditor(localDate()));
  const [importWeek, setImportWeek] = useState(() => navigation?.getJournalDraft()?.importWeek ?? localDate());
  const [pending, setPending] = useState<{ proceed: () => void; opener?: HTMLElement; focusAfter?: () => HTMLElement | null } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [saveFailure, setSaveFailure] = useState(0);
  const inFlight = useRef(false);
  const leaving = useRef(false);
  const editorLabel = useRef<HTMLParagraphElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const newEntryButton = useRef<HTMLButtonElement>(null);
  const decisionFocus = useRef<HTMLElement | null>(null);
  const keepEditingButton = useRef<HTMLButtonElement>(null);

  const entries = data?.entries ?? [];
  const { entryId, fields: { entryDate, title, body, feeling, tags } } = editor;
  const dayStreak = q.trim() || tag.trim() ? 0 : journalDayStreak(entries.map((e) => e.entryDate));
  const activeJournalHabits = useMemo(
    () => [...journalHabits].filter((h) => h.isActive).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    [journalHabits],
  );
  const promptUsed = body.includes(JOURNAL_PROMPT);
  const dirty = isDirtyJournal(editor);
  const canSave = dirty && Boolean(entryDate && body.trim());
  const wordCount = useMemo(() => (body.trim() ? body.trim().split(/\s+/).length : 0), [body]);
  const saving = create.isPending || update.isPending;
  const busy = saving || remove.isPending;

  const requestChange = useCallback((proceed: () => void, opener?: HTMLElement, focusAfter?: () => HTMLElement | null) => {
    if (inFlight.current) return;
    if (!dirty) { proceed(); focusAfter?.()?.focus(); return; }
    setDecisionError(null);
    setPending((current) => current ?? { proceed, opener, focusAfter });
  }, [dirty]);

  const requestExit = useCallback((proceed: () => void, opener?: HTMLElement) => {
    requestChange(() => {
      leaving.current = true;
      navigation?.retainJournalDraft(null);
      proceed();
    }, opener);
  }, [navigation, requestChange]);
  const isLeaving = useCallback(() => leaving.current, []);
  useJournalBrowserExit(dirty, isLeaving, requestExit);

  useLayoutEffect(() => {
    navigation?.retainJournalDraft(dirty ? { editor, query: q, tag, importWeek } : null);
  }, [dirty, editor, importWeek, navigation, q, tag]);

  useLayoutEffect(() => {
    if (dirty) return navigation?.register((proceed, opener) => requestExit(proceed, opener));
  }, [dirty, navigation, requestExit]);

  // After a failed save, return focus to a stable control (the dialog's
  // Keep editing button, or the editor's Save button) instead of <body>.
  useEffect(() => {
    if (!saveFailure) return;
    (pending ? keepEditingButton : saveButton).current?.focus();
  }, [saveFailure, pending]);

  function changeField(field: keyof JournalFields, value: string) {
    leaving.current = false;
    setEditor((current) => ({ ...current, fields: { ...current.fields, [field]: value } }));
    setSaveError(null);
  }

  function showEditor(entry?: JournalEntry) {
    setEditor(journalEditor(localDate(), entry));
    setSaveError(null);
  }

  function keepEditing() {
    if (inFlight.current) return;
    decisionFocus.current = pending?.opener ?? editorLabel.current;
    setPending(null);
  }

  async function submit(afterSave?: () => void) {
    if (!canSave || inFlight.current) return;
    inFlight.current = true;
    setSaveError(null);
    setDecisionError(null);
    try {
      const payload = { entryDate, title: title.trim() || null, body: body.trim(), feeling: (feeling || null) as JournalFeeling | null, tags: parseTags(tags) };
      const { entry } = entryId
        ? await update.mutateAsync({ id: entryId, ...payload })
        : await create.mutateAsync(payload);
      // Use the stored values (including normalized tags) as the new baseline.
      setEditor(journalEditor(localDate(), entry));
      navigation?.retainJournalDraft(null);
      if (linkedJournalHabitId) {
        celebrateCompletion({ emoji: "📖", label: "Journal saved — habit checked in" });
      }
    } catch (error) {
      if (afterSave) setDecisionError(errorMessage(error));
      else setSaveError(errorMessage(error));
      // The Save button is disabled while in flight, which drops focus to
      // <body> in browsers. Signal the effect below to restore it.
      setSaveFailure((count) => count + 1);
      return;
    } finally {
      inFlight.current = false;
    }
    afterSave?.();
  }

  function completeDecision() {
    if (!pending) return;
    decisionFocus.current = pending.focusAfter?.() ?? null;
    setPending(null);
    pending.proceed();
  }

  function discardChanges() {
    if (!pending || inFlight.current) return;
    setEditor((current) => ({ ...current, fields: current.baseline }));
    setSaveError(null);
    navigation?.retainJournalDraft(null);
    completeDecision();
  }

  function removeEntry(entry: JournalEntry) {
    if (entryId === entry.id && dirty) {
      setSaveError("Save or close this entry before deleting it.");
      editorLabel.current?.focus();
      return;
    }
    if (inFlight.current || !window.confirm("Delete this journal entry?")) return;
    if (entryId !== entry.id) { remove.mutate(entry.id); return; }
    inFlight.current = true;
    void remove.mutateAsync(entry.id).then(() => {
      showEditor();
      newEntryButton.current?.focus();
    }).catch((error: unknown) => {
      setSaveError(errorMessage(error));
    }).finally(() => { inFlight.current = false; });
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <GrowSectionNav />
      <PageHeader
        eyebrow="Grow"
        title="Journal"
        description="A private place to think. Nothing here is shared."
        actions={<Button ref={newEntryButton} disabled={busy} onClick={(event) => requestChange(() => showEditor(), event.currentTarget, () => editorLabel.current)}><Plus className="size-4" /> New entry</Button>}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {/* Writing surface. */}
        <Card className="self-start">
          <CardHeader className="gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p ref={editorLabel} tabIndex={-1} className="scroll-mt-20 text-[0.6875rem] font-semibold tracking-[0.16em] text-[var(--label-accent)] uppercase">
                {entryId ? "Editing entry" : "New entry"}
              </p>
              <div className="flex flex-col items-end gap-1">
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {dayStreak > 0 ? (
                    <span className="rounded-full border border-[var(--label-accent)] bg-[var(--accent-wash)] px-2.5 py-0.5 text-xs font-semibold text-[var(--label-accent)]">
                      {dayStreak}-day streak
                    </span>
                  ) : null}
                  <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Private</span>
                </div>
                <p role="status" className="text-xs text-muted-foreground">
                  {saving ? "Saving…" : dirty ? "Unsaved changes" : entryId ? "Saved" : null}
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
              <Input
                aria-label="Entry title"
                value={title}
                onChange={(e) => changeField("title", e.target.value)}
                readOnly={busy}
                placeholder="Title (optional)"
                maxLength={160}
                className="h-auto border-0 bg-transparent px-0 font-serif text-2xl font-medium tracking-tight shadow-none focus-visible:ring-0"
              />
              <div className="grid gap-1">
                <Label htmlFor="journal-date" className="text-xs">Date</Label>
                <Input id="journal-date" type="date" value={entryDate} readOnly={busy} onChange={(e) => changeField("entryDate", e.target.value)} />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Feeling">
              <span className="mr-1 text-sm text-muted-foreground">Feeling</span>
              {JOURNAL_FEELINGS.map((f) => {
                const selected = feeling === f;
                return (
                  <button
                    key={f}
                    type="button"
                    disabled={busy}
                    aria-pressed={selected}
                    onClick={() => changeField("feeling", selected ? "" : f)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-sm capitalize transition-colors disabled:opacity-50",
                      selected
                        ? "border-[var(--label-accent)] bg-[var(--accent-wash)] font-semibold text-foreground"
                        : "border-border text-muted-foreground hover:border-[var(--label-accent)] hover:text-foreground",
                    )}
                  >
                    {f}
                  </button>
                );
              })}
              <span className="rounded-full bg-[var(--accent-wash)] px-1.5 py-0.5 text-[0.625rem] font-semibold text-[var(--label-accent)]">New</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color-mix(in_oklab,var(--label-accent)_35%,var(--border))] bg-[var(--accent-wash)]/60 px-3 py-2">
              <p className="text-sm text-foreground">
                <strong>Prompt</strong> · {JOURNAL_PROMPT}
              </p>
              <button
                type="button"
                disabled={busy || promptUsed}
                onClick={() => changeField("body", body.trim() ? `${JOURNAL_PROMPT}\n\n${body}` : `${JOURNAL_PROMPT}\n\n`)}
                className="text-sm font-semibold text-[var(--label-accent)] underline underline-offset-4 disabled:no-underline disabled:opacity-60"
              >
                {promptUsed ? "Added" : "Use prompt"}
              </button>
            </div>
            <Textarea
              aria-label="Journal entry"
              value={body}
              onChange={(e) => changeField("body", e.target.value)}
              readOnly={busy}
              placeholder="Start writing…"
              maxLength={12000}
              className={cn("min-h-[44vh] resize-y border-0 bg-transparent px-0 text-base leading-[1.75rem] shadow-none focus-visible:ring-0", styles.journalBody)}
            />
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="grid min-w-56 flex-1 gap-1.5">
                <Label htmlFor="journal-tags" className="text-xs">Tags (comma separated)</Label>
                <Input id="journal-tags" value={tags} readOnly={busy} onChange={(e) => changeField("tags", e.target.value)} placeholder="reflection, work" />
              </div>
              <div className="flex items-start gap-3">
                <div className="grid gap-0.5">
                  <Label htmlFor="journal-habit-link" className="text-sm font-medium">Mark Journal done when I save</Label>
                  <p className="text-xs text-muted-foreground">
                    {activeJournalHabits.length === 0
                      ? "No habits yet — saving won't check anything in."
                      : "Counts for that entry's date."}
                  </p>
                </div>
                <Switch
                  id="journal-habit-link"
                  checked={Boolean(linkedJournalHabitId)}
                  disabled={busy || updatePreferences.isPending || activeJournalHabits.length === 0}
                  onCheckedChange={(checked) => {
                    if (!checked) {
                      updatePreferences.mutate({ journalHabitId: null });
                      return;
                    }
                    const pick =
                      activeJournalHabits.find((h) => /journal/i.test(h.name)) ?? activeJournalHabits[0];
                    if (pick) updatePreferences.mutate({ journalHabitId: pick.id });
                  }}
                  aria-label="Mark Journal habit done when I save"
                />
              </div>
            </div>
            {saveError ? <p role="alert" className="text-sm text-destructive">{saveError}</p> : null}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <p className="text-xs text-muted-foreground tabular-nums">{wordCount} {wordCount === 1 ? "word" : "words"}</p>
              <div className="flex gap-2">
                {entryId ? (
                  <Button variant="ghost" disabled={busy} onClick={(event) => requestChange(() => showEditor(), event.currentTarget, () => newEntryButton.current)}>Close</Button>
                ) : null}
                <Button ref={saveButton} onClick={() => void submit()} disabled={busy || !canSave}>
                  {entryId ? "Save changes" : "Save entry"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* History rail. */}
        <aside className="space-y-4">
          <div className="grid gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search journal"
                placeholder="Search entries"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-9"
              />
            </div>
            <Input aria-label="Filter by tag" placeholder="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} />
          </div>

          <Card size="sm">
            <CardHeader className="gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-serif text-lg font-medium">Entries</h3>
                <span className="text-xs text-muted-foreground">{entries.length} {entries.length === 1 ? "entry" : "entries"}</span>
              </div>
            </CardHeader>
            <CardContent className="space-y-1">
              {isLoading ? (
                <RowsSkeleton rows={4} />
              ) : isError ? (
                <p className="text-sm text-destructive">Could not load journal entries.</p>
              ) : entries.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  {q || tag ? "No entries match this filter." : "No journal entries yet. Start with the page on the left."}
                </p>
              ) : (
                entries.map((entry) => {
                  const isActive = entryId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        "group flex items-start gap-1 rounded-lg transition-colors",
                        isActive ? "bg-[var(--accent-wash)]" : "hover:bg-muted/50"
                      )}
                    >
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(event) => {
                          if (isActive) editorLabel.current?.focus();
                          else requestChange(() => showEditor(entry), event.currentTarget, () => editorLabel.current);
                        }}
                        className="min-w-0 flex-1 px-2.5 py-2 text-left"
                      >
                        <span className="flex items-start gap-3">
                          <span className="w-9 shrink-0 text-center">
                            <span className="block text-[0.625rem] font-bold tracking-[0.14em] text-[var(--label-accent)]">{entryDateParts(entry.entryDate).month}</span>
                            <span className="block font-serif text-2xl leading-none font-medium">{entryDateParts(entry.entryDate).day}</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{entry.title || "Untitled entry"}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{fmtEntryDate(entry.entryDate)}{entry.feeling ? ` · ${entry.feeling}` : ""}</span>
                            <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{entry.body}</span>
                            {entry.tags.length ? (
                              <span className="mt-1 block truncate text-xs text-[var(--label-accent)]">{entry.tags.map((t) => `#${t}`).join(" ")}</span>
                            ) : null}
                          </span>
                        </span>
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className={cn("mt-1.5 mr-1", styles.deleteEntryBtn)}
                        aria-label={`Delete ${entry.title || "entry"}`}
                        disabled={busy}
                        onClick={() => removeEntry(entry)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <details className="rounded-xl border border-border/70 px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
              Import from weekly review
            </summary>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Creates a private entry from an existing weekly reflection. Explicit, no auto-sync.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="import-week" className="text-xs">Week date</Label>
                <Input id="import-week" type="date" value={importWeek} onChange={(e) => setImportWeek(e.target.value)} />
              </div>
              <Button variant="outline" onClick={() => importWeekly.mutate(importWeek)} disabled={importWeekly.isPending}>
                Import
              </Button>
            </div>
          </details>
        </aside>
      </div>

      <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) keepEditing(); }}>
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] overflow-y-auto"
          showCloseButton={false}
          onOpenAutoFocus={(event) => { event.preventDefault(); keepEditingButton.current?.focus(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = decisionFocus.current;
            decisionFocus.current = null;
            if (target) (target.isConnected ? target : editorLabel.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Unsaved journal changes</DialogTitle>
            <DialogDescription>
              Save your changes before continuing, discard them, or keep editing this entry.
              {!canSave ? " Add a date and some writing before saving." : ""}
            </DialogDescription>
          </DialogHeader>
          {decisionError ? <p role="alert" className="text-sm text-destructive">{decisionError}</p> : null}
          <DialogFooter className="sm:flex-wrap">
            <Button ref={keepEditingButton} variant="outline" disabled={busy} onClick={keepEditing}>Keep editing</Button>
            <Button variant="ghost" disabled={busy} onClick={discardChanges}>Discard</Button>
            <Button disabled={busy || !canSave} onClick={() => void submit(completeDecision)}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
