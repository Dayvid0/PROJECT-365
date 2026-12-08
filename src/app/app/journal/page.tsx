"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCreateJournalEntry, useDeleteJournalEntry, useImportWeeklyJournal, useJournal, useUpdateJournalEntry } from "@/lib/hooks/use-journal";
import type { JournalEntry } from "@/domain/journal";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";

function localDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseTags(v: string): string[] { return v.split(",").map(s => s.trim()).filter(Boolean); }

export default function JournalPage() {
  const userId = useWorkspaceUserId();
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const { data, isLoading, isError } = useJournal(userId, { q: q.trim() || undefined, tag: tag.trim() || undefined });
  const create = useCreateJournalEntry(userId);
  const update = useUpdateJournalEntry(userId);
  const remove = useDeleteJournalEntry(userId);
  const importWeekly = useImportWeeklyJournal(userId);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [entryDate, setEntryDate] = useState(localDate());
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [importWeek, setImportWeek] = useState(localDate());

  const entries = data?.entries ?? [];

  function openNew() {
    setEditing(null); setEntryDate(localDate()); setTitle(""); setBody(""); setTags(""); setOpen(true);
  }
  function openEdit(e: JournalEntry) {
    setEditing(e); setEntryDate(e.entryDate); setTitle(e.title ?? ""); setBody(e.body); setTags(e.tags.join(", ")); setOpen(true);
  }
  async function submit() {
    if (!body.trim()) return;
    const payload = { entryDate, title: title.trim() || null, body: body.trim(), tags: parseTags(tags) };
    if (editing) await update.mutateAsync({ id: editing.id, ...payload });
    else await create.mutateAsync(payload);
    setOpen(false);
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <GrowSectionNav />
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>PRIVATE JOURNAL</span>
          <h1 className={styles.title}>Journal</h1>
          <p className={styles.subtitle}>Private entries. Nothing here is shared.</p>
        </div>
        <Button onClick={openNew}><Plus className="size-4" /> New entry</Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Input aria-label="Search journal" placeholder="Search entries" value={q} onChange={(e) => setQ(e.target.value)} />
        <Input aria-label="Filter by tag" placeholder="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} />
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Import from weekly review</CardTitle>
          <CardDescription>Creates a private journal entry from an existing weekly reflection (explicit, no auto-sync).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 items-end">
          <div className="grid gap-1.5"><Label htmlFor="import-week">Week date</Label><Input id="import-week" type="date" value={importWeek} onChange={(e) => setImportWeek(e.target.value)} /></div>
          <Button variant="outline" onClick={() => importWeekly.mutate(importWeek)} disabled={importWeekly.isPending}>Import reflection</Button>
        </CardContent>
      </Card>

      {isLoading ? <div className="h-48 animate-pulse rounded-lg bg-muted" /> : isError ? <p className="text-sm text-destructive">Could not load journal entries.</p> : entries.length === 0 ? (
        <Card className="border-border bg-card"><CardContent className="py-8 text-center text-sm text-muted-foreground">No journal entries yet.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <Card key={entry.id} className="border-border bg-card">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">{entry.title || "Untitled entry"}</CardTitle>
                    <CardDescription>{entry.entryDate}{entry.source === "weekly_review" ? " · imported from weekly review" : ""}{entry.tags.length ? ` · ${entry.tags.map(t => `#${t}`).join(" ")}` : ""}</CardDescription>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(entry)}>Edit</Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${entry.title || "entry"}`} onClick={() => { if (window.confirm("Delete this journal entry?")) remove.mutate(entry.id); }}><Trash2 className="size-4" /></Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent><p className="text-sm whitespace-pre-wrap text-muted-foreground">{entry.body}</p></CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit entry" : "New journal entry"}</DialogTitle>
            <DialogDescription>Private by default. Only you can see this.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="journal-date">Date</Label><Input id="journal-date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="journal-title">Title (optional)</Label><Input id="journal-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} /></div>
            <div className="grid gap-1.5"><Label htmlFor="journal-body">Entry</Label><Textarea id="journal-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={12000} className="min-h-40" /></div>
            <div className="grid gap-1.5"><Label htmlFor="journal-tags">Tags (comma separated)</Label><Input id="journal-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="reflection, work" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void submit()} disabled={create.isPending || update.isPending || !body.trim()}>{editing ? "Save" : "Create entry"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
