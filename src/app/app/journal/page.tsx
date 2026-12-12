"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Plus, Search, Trash2 } from "lucide-react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import type { JournalEntry } from "@/domain/journal";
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
  const { entryId, fields: { entryDate, title, body, tags } } = editor;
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
      const payload = { entryDate, title: title.trim() || null, body: body.trim(), tags: parseTags(tags) };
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
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p ref={editorLabel} tabIndex={-1} className="scroll-mt-20 text-[0.6875rem] font-semibold tracking-[0.16em] text-[var(--label-accent)] uppercase">
                {entryId ? "Editing entry" : "New entry"}
              </p>
              <p role="status" className="text-xs text-muted-foreground">
                {saving ? "Saving…" : dirty ? "Unsaved changes" : entryId ? "Saved" : "Private"}
              </p>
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
            <Textarea
              aria-label="Journal entry"
              value={body}
              onChange={(e) => changeField("body", e.target.value)}
              readOnly={busy}
              placeholder="Start writing…"
              maxLength={12000}
              className={cn("min-h-[44vh] resize-y border-0 bg-transparent px-0 text-base leading-[1.75rem] shadow-none focus-visible:ring-0", styles.journalBody)}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="journal-tags" className="text-xs">Tags (comma separated)</Label>
              <Input id="journal-tags" value={tags} readOnly={busy} onChange={(e) => changeField("tags", e.target.value)} placeholder="reflection, work" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="journal-habit-link" className="text-xs">Habit checked in on save</Label>
              <Select
                value={linkedJournalHabitId ?? "none"}
                disabled={busy || updatePreferences.isPending}
                onValueChange={(value) =>
                  updatePreferences.mutate({ journalHabitId: value === "none" ? null : value })
                }
              >
                <SelectTrigger id="journal-habit-link" className="w-full max-w-xs" aria-label="Habit checked in on journal save">
                  <SelectValue placeholder="No linked habit" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No linked habit</SelectItem>
                  {linkedJournalHabitId && !journalHabits.some((habit) => habit.id === linkedJournalHabitId) ? (
                    <SelectItem value={linkedJournalHabitId}>Linked habit (unavailable)</SelectItem>
                  ) : null}
                  {[...journalHabits]
                    .filter((habit) => habit.isActive)
                    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
                    .map((habit) => (
                      <SelectItem key={habit.id} value={habit.id}>{habit.name}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {linkedJournalHabitId
                  ? "Saving an entry marks this habit done for that entry's date."
                  : "Link a habit and saving an entry will check it in automatically."}
              </p>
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
              <p className="flex items-center gap-2 text-sm font-medium">
                <BookOpen className="size-4 text-muted-foreground" /> Entries
              </p>
              <p className="text-xs text-muted-foreground">{entries.length} {entries.length === 1 ? "entry" : "entries"}</p>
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
                        <p className="truncate text-sm font-medium">{entry.title || "Untitled entry"}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{fmtEntryDate(entry.entryDate)}</p>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{entry.body}</p>
                        {entry.tags.length ? (
                          <p className="mt-1 truncate text-xs text-[var(--label-accent)]">{entry.tags.map((t) => `#${t}`).join(" ")}</p>
                        ) : null}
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
