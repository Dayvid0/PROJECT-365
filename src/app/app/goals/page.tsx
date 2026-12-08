"use client";

import { useState } from "react";
import { Plus, Trash2, Target, Link2 } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Goal } from "@/domain/goals";
import { useAddGoalLink, useAddGoalProgress, useAddMilestone, useCreateGoal, useDeleteGoal, useDeleteGoalLink, useDeleteMilestone, useGoals, useToggleMilestone, useUpdateGoal } from "@/lib/hooks/use-goals";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";

function localDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type GoalForm = { title: string; description: string; targetValue: string; currentValue: string; unit: string; startDate: string; targetDate: string; status: "active" | "completed" | "archived"; reviewNote: string };
const emptyForm = (): GoalForm => ({ title: "", description: "", targetValue: "", currentValue: "0", unit: "", startDate: "", targetDate: "", status: "active", reviewNote: "" });

export default function GoalsPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useGoals(userId);
  const create = useCreateGoal(userId);
  const update = useUpdateGoal(userId);
  const remove = useDeleteGoal(userId);
  const addMilestone = useAddMilestone(userId);
  const toggleMilestone = useToggleMilestone(userId);
  const deleteMilestone = useDeleteMilestone(userId);
  const addLink = useAddGoalLink(userId);
  const deleteLink = useDeleteGoalLink(userId);
  const addProgress = useAddGoalProgress(userId);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [form, setForm] = useState<GoalForm>(emptyForm());
  const [milestoneTitle, setMilestoneTitle] = useState<Record<string, string>>({});
  const [linkDraft, setLinkDraft] = useState<Record<string, { entityType: string; entityId: string; label: string }>>({});
  const [progressDraft, setProgressDraft] = useState<Record<string, { value: string; note: string }>>({});

  const goals = data?.goals ?? [];
  const active = goals.filter((g) => g.status === "active");
  const done = goals.filter((g) => g.status !== "active");

  function openNew() { setEditing(null); setForm(emptyForm()); setOpen(true); }
  function openEdit(g: Goal) {
    setEditing(g);
    setForm({ title: g.title, description: g.description ?? "", targetValue: g.targetValue?.toString() ?? "", currentValue: String(g.currentValue ?? 0), unit: g.unit ?? "", startDate: g.startDate ?? "", targetDate: g.targetDate ?? "", status: g.status, reviewNote: g.reviewNote ?? "" });
    setOpen(true);
  }

  async function submit() {
    if (!form.title.trim()) return;
    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      targetValue: form.targetValue.trim() ? Number(form.targetValue) : null,
      currentValue: form.currentValue.trim() ? Number(form.currentValue) : 0,
      unit: form.unit.trim() || null,
      startDate: form.startDate || null,
      targetDate: form.targetDate || null,
      reviewNote: form.reviewNote.trim() || null,
    };
    if (editing) await update.mutateAsync({ id: editing.id, ...payload, status: form.status });
    else await create.mutateAsync(payload);
    setOpen(false);
  }

  function progress(g: Goal): string {
    if (g.targetValue == null || g.targetValue <= 0) return `${g.currentValue}${g.unit ? ` ${g.unit}` : ""}`;
    const pct = Math.min(100, Math.round((g.currentValue / g.targetValue) * 100));
    return `${g.currentValue}/${g.targetValue}${g.unit ? ` ${g.unit}` : ""} (${pct}%)`;
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <GrowSectionNav />
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>GOALS</span>
          <h1 className={styles.title}>Goals</h1>
          <p className={styles.subtitle}>Personal goals with measurable progress. Linked work stays in its own module (no duplicate tasks/habits/finance records).</p>
        </div>
        <Button onClick={openNew}><Plus className="size-4" /> New goal</Button>
      </div>

      {isLoading ? <div className="h-48 animate-pulse rounded-lg bg-muted" /> : isError ? <p className="text-sm text-destructive">Could not load goals.</p> : goals.length === 0 ? (
        <Card className="border-border bg-card"><CardContent className="py-10 text-center"><Target className="mx-auto mb-3 size-8 text-muted-foreground" /><p className="text-sm text-muted-foreground">No goals yet. Create one to start tracking progress.</p></CardContent></Card>
      ) : (
        <div className="space-y-6">
          {[{ label: "Active", items: active }, { label: "Completed / Archived", items: done }].filter(g => g.items.length > 0).map((group) => (
            <div key={group.label} className="space-y-3">
              <h2 className="text-sm font-medium text-muted-foreground">{group.label}</h2>
              {group.items.map((goal) => (
                <Card key={goal.id} className="border-border bg-card">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <CardTitle className="text-base">{goal.title}</CardTitle>
                          <Badge variant={goal.status === "active" ? "default" : "secondary"}>{goal.status}</Badge>
                        </div>
                        <CardDescription>
                          {progress(goal)}
                          {goal.startDate ? ` · start ${goal.startDate}` : ""}
                          {goal.targetDate ? ` · target ${goal.targetDate}` : ""}
                          {goal.completedAt ? ` · completed ${goal.completedAt.slice(0, 10)}` : ""}
                        </CardDescription>
                        {goal.description ? <p className="text-sm text-muted-foreground whitespace-pre-wrap">{goal.description}</p> : null}
                        {goal.reviewNote ? <p className="text-xs text-muted-foreground">Review: {goal.reviewNote}</p> : null}
                      </div>
                      <div className="flex gap-1 flex-wrap justify-end">
                        <Button variant="ghost" size="sm" onClick={() => openEdit(goal)}>Edit</Button>
                        {goal.status !== "completed" ? <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: goal.id, status: "completed" })}>Complete</Button> : null}
                        {goal.status === "active" ? <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: goal.id, status: "archived" })}>Archive</Button> : <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: goal.id, status: "active" })}>Reopen</Button>}
                        <Button variant="ghost" size="icon" aria-label={`Delete ${goal.title}`} onClick={() => { if (window.confirm("Delete this goal and its milestones/links/history?")) remove.mutate(goal.id); }}><Trash2 className="size-4" /></Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <p className="mb-2 text-sm font-medium">Progress history</p>
                      <div className="flex flex-wrap gap-2 items-end mb-2">
                        <div className="grid gap-1"><Label className="text-xs" htmlFor={`prog-val-${goal.id}`}>Value</Label><Input id={`prog-val-${goal.id}`} type="number" min={0} className="w-28" value={progressDraft[goal.id]?.value ?? String(goal.currentValue)} onChange={(e) => setProgressDraft((s) => ({ ...s, [goal.id]: { value: e.target.value, note: s[goal.id]?.note ?? "" } }))} /></div>
                        <div className="grid gap-1 flex-1 min-w-40"><Label className="text-xs" htmlFor={`prog-note-${goal.id}`}>Note (optional)</Label><Input id={`prog-note-${goal.id}`} value={progressDraft[goal.id]?.note ?? ""} onChange={(e) => setProgressDraft((s) => ({ ...s, [goal.id]: { value: s[goal.id]?.value ?? String(goal.currentValue), note: e.target.value } }))} placeholder="What changed?" /></div>
                        <Button variant="outline" onClick={() => { const d = progressDraft[goal.id]; const value = Number(d?.value ?? goal.currentValue); if (!Number.isFinite(value) || value < 0) return; addProgress.mutate({ goalId: goal.id, value, note: d?.note?.trim() || null, recordedOn: localDate() }); setProgressDraft((s) => ({ ...s, [goal.id]: { value: String(value), note: "" } })); }}>Log progress</Button>
                      </div>
                      {goal.progressHistory.length === 0 ? <p className="text-xs text-muted-foreground">No progress entries yet.</p> : (
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {goal.progressHistory.slice(0, 5).map((p) => <li key={p.id}>{p.recordedOn}: {p.value}{goal.unit ? ` ${goal.unit}` : ""}{p.note ? ` — ${p.note}` : ""}</li>)}
                        </ul>
                      )}
                    </div>

                    <div>
                      <p className="mb-2 text-sm font-medium">Milestones</p>
                      <div className="space-y-2">
                        {goal.milestones.length === 0 ? <p className="text-xs text-muted-foreground">No milestones.</p> : goal.milestones.map((m) => (
                          <label key={m.id} className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={!!m.completedAt} onChange={(e) => toggleMilestone.mutate({ goalId: goal.id, milestoneId: m.id, completed: e.target.checked })} className="size-4 rounded border-border" />
                            <span className={cn(m.completedAt && "line-through text-muted-foreground")}>{m.title}</span>
                            {m.dueDate ? <span className="text-xs text-muted-foreground">({m.dueDate})</span> : null}
                            <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label={`Delete milestone ${m.title}`} onClick={(e) => { e.preventDefault(); deleteMilestone.mutate({ goalId: goal.id, milestoneId: m.id }); }}><Trash2 className="size-3.5" /></Button>
                          </label>
                        ))}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <Input aria-label={`New milestone for ${goal.title}`} placeholder="Add milestone" value={milestoneTitle[goal.id] ?? ""} onChange={(e) => setMilestoneTitle((s) => ({ ...s, [goal.id]: e.target.value }))} />
                        <Button variant="outline" onClick={() => { const title = (milestoneTitle[goal.id] ?? "").trim(); if (!title) return; addMilestone.mutate({ goalId: goal.id, title }); setMilestoneTitle((s) => ({ ...s, [goal.id]: "" })); }}>Add</Button>
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 text-sm font-medium flex items-center gap-2"><Link2 className="size-4" /> Links (existing records only)</p>
                      <div className="space-y-2">
                        {goal.links.length === 0 ? <p className="text-xs text-muted-foreground">No linked entities.</p> : goal.links.map((l) => (
                          <div key={l.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                            <span><span className="text-muted-foreground">{l.entityType}:</span> {l.label || l.entityId}</span>
                            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Remove link" onClick={() => deleteLink.mutate({ goalId: goal.id, linkId: l.id })}><Trash2 className="size-3.5" /></Button>
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-[140px_1fr_1fr_auto]">
                        <Select value={linkDraft[goal.id]?.entityType ?? "habit"} onValueChange={(v) => setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: v, entityId: s[goal.id]?.entityId ?? "", label: s[goal.id]?.label ?? "" } }))}>
                          <SelectTrigger aria-label="Link type"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="habit">Habit</SelectItem>
                            <SelectItem value="task">Task</SelectItem>
                            <SelectItem value="finance">Finance</SelectItem>
                            <SelectItem value="journal">Journal</SelectItem>
                          </SelectContent>
                        </Select>
                        <Input aria-label="Linked entity ID" placeholder="Entity ID" value={linkDraft[goal.id]?.entityId ?? ""} onChange={(e) => setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: s[goal.id]?.entityType ?? "habit", entityId: e.target.value, label: s[goal.id]?.label ?? "" } }))} />
                        <Input aria-label="Link label" placeholder="Label (optional)" value={linkDraft[goal.id]?.label ?? ""} onChange={(e) => setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: s[goal.id]?.entityType ?? "habit", entityId: s[goal.id]?.entityId ?? "", label: e.target.value } }))} />
                        <Button variant="outline" onClick={() => { const d = linkDraft[goal.id]; if (!d?.entityId.trim()) return; addLink.mutate({ goalId: goal.id, entityType: d.entityType, entityId: d.entityId.trim(), label: d.label.trim() || null }); setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: d.entityType, entityId: "", label: "" } })); }}>Link</Button>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">Links reference existing habits/tasks/finance/journal records by ID; no duplicate records are created.</p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit goal" : "New goal"}</DialogTitle>
            <DialogDescription>Personal goal (not a finance savings/debt record). Track measurable progress and link existing work.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="goal-title">Title</Label><Input id="goal-title" value={form.title} onChange={(e) => setForm((s) => ({ ...s, title: e.target.value }))} maxLength={160} /></div>
            <div className="grid gap-1.5"><Label htmlFor="goal-desc">Description</Label><Textarea id="goal-desc" value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} maxLength={2000} /></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5"><Label htmlFor="goal-current">Current value</Label><Input id="goal-current" type="number" min={0} value={form.currentValue} onChange={(e) => setForm((s) => ({ ...s, currentValue: e.target.value }))} /></div>
              <div className="grid gap-1.5"><Label htmlFor="goal-target">Target value</Label><Input id="goal-target" type="number" min={0} value={form.targetValue} onChange={(e) => setForm((s) => ({ ...s, targetValue: e.target.value }))} placeholder="Optional" /></div>
              <div className="grid gap-1.5"><Label htmlFor="goal-unit">Unit</Label><Input id="goal-unit" value={form.unit} onChange={(e) => setForm((s) => ({ ...s, unit: e.target.value }))} placeholder="e.g. pages" maxLength={40} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="goal-start">Start date</Label><Input id="goal-start" type="date" value={form.startDate} onChange={(e) => setForm((s) => ({ ...s, startDate: e.target.value }))} /></div>
              <div className="grid gap-1.5"><Label htmlFor="goal-target-date">Target date</Label><Input id="goal-target-date" type="date" value={form.targetDate} onChange={(e) => setForm((s) => ({ ...s, targetDate: e.target.value }))} /></div>
            </div>
            <div className="grid gap-1.5"><Label htmlFor="goal-review">Review note</Label><Textarea id="goal-review" value={form.reviewNote} onChange={(e) => setForm((s) => ({ ...s, reviewNote: e.target.value }))} maxLength={2000} placeholder="Status/review notes (optional)" /></div>
            {editing ? (
              <div className="grid gap-1.5"><Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm((s) => ({ ...s, status: v as GoalForm["status"] }))}>
                  <SelectTrigger aria-label="Goal status"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="completed">Completed</SelectItem><SelectItem value="archived">Archived</SelectItem></SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void submit()} disabled={create.isPending || update.isPending || !form.title.trim()}>{editing ? "Save" : "Create goal"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
