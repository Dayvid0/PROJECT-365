"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, CheckCircle2, Plus, Target, Trash2, Link2, TrendingUp, X } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Goal } from "@/domain/goals";
import { useAddGoalLink, useAddGoalProgress, useAddMilestone, useCreateGoal, useDeleteGoal, useDeleteGoalLink, useDeleteMilestone, useGoals, useToggleMilestone, useUpdateGoal } from "@/lib/hooks/use-goals";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { PageHeader } from "@/components/ui/page-header";
import dialogStyles from "./goals-dialog.module.css";
import { useGoalDialogViewport } from "./use-goal-dialog-viewport";

function localDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtDate(dateKey: string | null): string | null {
  if (!dateKey) return null;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(
    new Date(`${dateKey.slice(0, 10)}T12:00:00`)
  );
}

function goalProgress(goal: Goal): number | null {
  if (goal.targetValue != null && goal.targetValue > 0) {
    return Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100));
  }
  if (goal.milestones.length > 0) {
    const done = goal.milestones.filter((m) => m.completedAt).length;
    return Math.round((done / goal.milestones.length) * 100);
  }
  return null;
}

type GoalForm = { title: string; description: string; targetValue: string; currentValue: string; unit: string; startDate: string; targetDate: string; status: "active" | "completed" | "archived"; reviewNote: string };
const emptyForm = (): GoalForm => ({ title: "", description: "", targetValue: "", currentValue: "0", unit: "", startDate: "", targetDate: "", status: "active", reviewNote: "" });
const MAX_GOAL_VALUE = 100_000_000;
const valueFields = [{ id: "goal-current", name: "Current value", key: "currentValue" }, { id: "goal-target", name: "Target value", key: "targetValue" }] as const;
type GoalValueField = (typeof valueFields)[number]["key"];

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
  const [form, setForm] = useState(emptyForm);
  const [invalid, setInvalid] = useState<{ field: GoalValueField; message: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const newGoalButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  const errorNotice = useRef<HTMLParagraphElement>(null);
  const submitting = useRef(false);
  const [milestoneTitle, setMilestoneTitle] = useState<Record<string, string>>({});
  const [linkDraft, setLinkDraft] = useState<Record<string, { entityType: string; entityId: string; label: string }>>({});
  const [progressDraft, setProgressDraft] = useState<Record<string, { value: string; note: string }>>({});

  const goals = data?.goals ?? [];
  const active = goals.filter((g) => g.status === "active");
  const done = goals.filter((g) => g.status !== "active");
  const pending = create.isPending || update.isPending;
  useGoalDialogViewport(open, dialog, fields);
  useLayoutEffect(() => {
    if (!invalid) return;
    const id = valueFields.find(({ key }) => key === invalid.field)?.id;
    const input = id ? fields.current?.querySelector<HTMLInputElement>(`#${id}`) : null;
    input?.focus();
    input?.closest("[data-goal-field]")?.scrollIntoView?.({ block: "nearest" });
  }, [invalid]);
  useLayoutEffect(() => {
    if (saveError) errorNotice.current?.focus();
  }, [saveError]);

  function openGoal(trigger: HTMLButtonElement, goal?: Goal) {
    opener.current = trigger;
    setInvalid(null);
    setSaveError(null);
    setEditing(goal ?? null);
    setForm(goal ? { title: goal.title, description: goal.description ?? "", targetValue: goal.targetValue?.toString() ?? "", currentValue: String(goal.currentValue ?? 0), unit: goal.unit ?? "", startDate: goal.startDate ?? "", targetDate: goal.targetDate ?? "", status: goal.status, reviewNote: goal.reviewNote ?? "" } : emptyForm());
    setOpen(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.title.trim() || submitting.current) return;
    setSaveError(null);
    for (const { id, key, name } of valueFields) {
      const input = event.currentTarget.elements.namedItem(id);
      const number = Number(form[key]);
      if ((input instanceof HTMLInputElement && input.validity.badInput) || !Number.isInteger(number) || number < 0 || number > MAX_GOAL_VALUE) {
        setInvalid({ field: key, message: `${name} must be a whole number from 0 to 100,000,000.` });
        return;
      }
    }
    setInvalid(null);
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
    submitting.current = true;
    try {
      if (editing) await update.mutateAsync({ id: editing.id, ...payload, status: form.status });
      else await create.mutateAsync(payload);
      setOpen(false);
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      submitting.current = false;
    }
  }

  function progressText(goal: Goal): string {
    if (goal.targetValue != null && goal.targetValue > 0) {
      return `${goal.currentValue}/${goal.targetValue}${goal.unit ? ` ${goal.unit}` : ""}`;
    }
    return `${goal.currentValue}${goal.unit ? ` ${goal.unit}` : ""}`;
  }

  function nextMilestone(goal: Goal) {
    return goal.milestones.find((m) => !m.completedAt) ?? null;
  }

  const groups = [
    { label: "Active", items: active },
    { label: "Completed / archived", items: done },
  ].filter((g) => g.items.length > 0);

  return (
    <div className={cn("space-y-6", styles.page)}>
      <GrowSectionNav />
      <PageHeader
        eyebrow="Grow"
        title="Goals"
        description="Personal goals with measurable progress and linked work. Links reference existing records — no duplicates."
        actions={<Button ref={newGoalButton} onClick={(event) => openGoal(event.currentTarget)}><Plus className="size-4" /> New goal</Button>}
      />

      {isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load goals.</p>
      ) : goals.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Target className="size-8 text-muted-foreground" />
            <div>
              <p className="font-serif text-xl">No goals yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Create one to give your effort a direction.</p>
            </div>
            <Button onClick={(event) => openGoal(event.currentTarget)}><Plus className="size-4" /> New goal</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.label} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl font-medium">{group.label}</h2>
                <span className="text-sm text-muted-foreground tabular-nums">{group.items.length}</span>
              </div>
              <div className="space-y-4">
                {group.items.map((goal) => {
                  const pct = goalProgress(goal);
                  const next = nextMilestone(goal);
                  const target = fmtDate(goal.targetDate);
                  return (
                    <Card key={goal.id}>
                      <CardHeader className="gap-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <CardTitle className="font-serif text-xl">{goal.title}</CardTitle>
                              <Badge variant={goal.status === "active" ? "default" : goal.status === "completed" ? "secondary" : "outline"}>
                                {goal.status}
                              </Badge>
                            </div>
                            {goal.description ? (
                              <p className="max-w-2xl text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
                                {goal.description}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap justify-end gap-1">
                             <Button variant="ghost" size="sm" onClick={(event) => openGoal(event.currentTarget, goal)}>Edit</Button>
                            {goal.status !== "completed" ? (
                              <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: goal.id, status: "completed" })}>Complete</Button>
                            ) : null}
                            {goal.status === "active" ? (
                              <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: goal.id, status: "archived" })}>Archive</Button>
                            ) : (
                              <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: goal.id, status: "active" })}>Reopen</Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${goal.title}`}
                              onClick={() => { if (window.confirm("Delete this goal and its milestones/links/history?")) remove.mutate(goal.id); }}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="font-medium tabular-nums">{progressText(goal)}</span>
                            <span className="text-muted-foreground tabular-nums">{pct == null ? "No target" : `${pct}%`}</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={pct == null ? "No measurable progress" : `${pct}% complete`}>
                            <div
                              className="h-full rounded-full bg-[var(--accent-icon)] transition-[width] duration-300"
                              style={{ width: `${pct ?? 0}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            {target ? (
                              <span className="inline-flex items-center gap-1.5">
                                <CalendarDays className="size-3.5" /> Target {target}
                              </span>
                            ) : null}
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="size-3.5" />
                              {goal.milestones.filter((m) => m.completedAt).length}/{goal.milestones.length} milestones
                            </span>
                            {goal.links.length > 0 ? <span>{goal.links.length} linked</span> : null}
                          </div>
                        </div>

                        {next ? (
                          <div className="flex items-center gap-2 rounded-lg bg-[var(--accent-wash)] px-3 py-2 text-sm">
                            <span className="text-xs font-semibold tracking-[0.12em] text-[var(--label-accent)] uppercase">Next</span>
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <span className="truncate">{next.title}</span>
                              {next.dueDate ? <span className="shrink-0 text-xs text-muted-foreground">{fmtDate(next.dueDate)}</span> : null}
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => toggleMilestone.mutate({ goalId: goal.id, milestoneId: next.id, completed: true })}
                            >
                              Mark done
                            </Button>
                          </div>
                        ) : null}
                      </CardHeader>

                      <CardContent className="space-y-5">
                        <div className="grid gap-6 lg:grid-cols-2">
                          <section>
                            <p className="mb-2 text-sm font-medium">Milestones</p>
                            <div className="space-y-1">
                              {goal.milestones.length === 0 ? (
                                <p className="text-sm text-muted-foreground">No milestones yet.</p>
                              ) : (
                                goal.milestones.map((m) => (
                                  <label key={m.id} className="group flex items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-muted/50">
                                    <input
                                      type="checkbox"
                                      checked={!!m.completedAt}
                                      onChange={(e) => toggleMilestone.mutate({ goalId: goal.id, milestoneId: m.id, completed: e.target.checked })}
                                      className="size-4 rounded border-border"
                                    />
                                    <span className={cn("min-w-0 flex-1", m.completedAt && "text-muted-foreground line-through")}>{m.title}</span>
                                    {m.dueDate ? <span className="shrink-0 text-xs text-muted-foreground">{fmtDate(m.dueDate)}</span> : null}
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      className="opacity-0 group-hover:opacity-100"
                                      aria-label={`Delete milestone ${m.title}`}
                                      onClick={(e) => { e.preventDefault(); deleteMilestone.mutate({ goalId: goal.id, milestoneId: m.id }); }}
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  </label>
                                ))
                              )}
                            </div>
                            <div className="mt-2 flex gap-2">
                              <Input
                                aria-label={`New milestone for ${goal.title}`}
                                placeholder="Add milestone"
                                value={milestoneTitle[goal.id] ?? ""}
                                onChange={(e) => setMilestoneTitle((s) => ({ ...s, [goal.id]: e.target.value }))}
                              />
                              <Button
                                variant="outline"
                                onClick={() => {
                                  const title = (milestoneTitle[goal.id] ?? "").trim();
                                  if (!title) return;
                                  addMilestone.mutate({ goalId: goal.id, title });
                                  setMilestoneTitle((s) => ({ ...s, [goal.id]: "" }));
                                }}
                              >
                                Add
                              </Button>
                            </div>
                          </section>

                          <section>
                            <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                              <TrendingUp className="size-4" /> Log progress
                            </p>
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="grid gap-1">
                                <Label className="text-xs" htmlFor={`prog-val-${goal.id}`}>Value</Label>
                                <Input
                                  id={`prog-val-${goal.id}`}
                                  type="number"
                                  min={0}
                                  className="w-28"
                                  value={progressDraft[goal.id]?.value ?? String(goal.currentValue)}
                                  onChange={(e) => setProgressDraft((s) => ({ ...s, [goal.id]: { value: e.target.value, note: s[goal.id]?.note ?? "" } }))}
                                />
                              </div>
                              <div className="grid min-w-40 flex-1 gap-1">
                                <Label className="text-xs" htmlFor={`prog-note-${goal.id}`}>Note (optional)</Label>
                                <Input
                                  id={`prog-note-${goal.id}`}
                                  value={progressDraft[goal.id]?.note ?? ""}
                                  onChange={(e) => setProgressDraft((s) => ({ ...s, [goal.id]: { value: s[goal.id]?.value ?? String(goal.currentValue), note: e.target.value } }))}
                                  placeholder="What changed?"
                                />
                              </div>
                              <Button
                                variant="outline"
                                onClick={() => {
                                  const d = progressDraft[goal.id];
                                  const value = Number(d?.value ?? goal.currentValue);
                                  if (!Number.isFinite(value) || value < 0) return;
                                  addProgress.mutate({ goalId: goal.id, value, note: d?.note?.trim() || null, recordedOn: localDate() });
                                  setProgressDraft((s) => ({ ...s, [goal.id]: { value: String(value), note: "" } }));
                                }}
                              >
                                Log
                              </Button>
                            </div>
                            {goal.progressHistory.length === 0 ? (
                              <p className="mt-2 text-xs text-muted-foreground">No progress entries yet.</p>
                            ) : (
                              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                                {goal.progressHistory.slice(0, 5).map((p) => (
                                  <li key={p.id}>
                                    <span className="font-medium text-foreground">{p.recordedOn}</span> · {p.value}{goal.unit ? ` ${goal.unit}` : ""}{p.note ? ` — ${p.note}` : ""}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </section>
                        </div>

                        <details className="rounded-lg border border-border/70 px-3 py-2">
                          <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
                            <Link2 className="size-4" /> Linked records ({goal.links.length})
                            {goal.reviewNote ? <span className="ml-auto text-xs font-normal">Review note</span> : null}
                          </summary>
                          {goal.reviewNote ? (
                            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Review: {goal.reviewNote}</p>
                          ) : null}
                          <div className="mt-3 space-y-2">
                            {goal.links.length === 0 ? (
                              <p className="text-xs text-muted-foreground">No linked entities.</p>
                            ) : (
                              goal.links.map((l) => (
                                <div key={l.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                                  <span className="min-w-0 truncate"><span className="text-muted-foreground">{l.entityType}:</span> {l.label || l.entityId}</span>
                                  <Button variant="ghost" size="icon-xs" aria-label="Remove link" onClick={() => deleteLink.mutate({ goalId: goal.id, linkId: l.id })}>
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              ))
                            )}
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
                          <p className="mt-1 text-xs text-muted-foreground">Links reference existing records by ID; no duplicate records are created.</p>
                        </details>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={(next) => { if (!next && !submitting.current) setOpen(false); }}>
        <DialogContent
          ref={dialog}
          className={cn("sm:max-w-xl", dialogStyles.dialog)}
          showCloseButton={false}
          onOpenAutoFocus={(event) => { event.preventDefault(); dialogTitle.current?.focus(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = opener.current;
            trigger?.focus();
            if (document.activeElement !== trigger) newGoalButton.current?.focus();
          }}
        >
          <form className={dialogStyles.form} onSubmit={(event) => void submit(event)} noValidate>
            <DialogHeader className="relative shrink-0 border-b border-border/70 py-3 pr-16 pl-4 sm:pl-5">
              <DialogTitle ref={dialogTitle} tabIndex={-1}>{editing ? "Edit goal" : "New goal"}</DialogTitle>
              <DialogDescription>Track a personal goal, separate from Finance.</DialogDescription>
              <DialogClose asChild>
                <Button type="button" variant="ghost" size="icon" aria-label="Close" disabled={pending} className="absolute top-2 right-2 size-11">
                  <X aria-hidden="true" />
                </Button>
              </DialogClose>
            </DialogHeader>
            <div ref={fields} className={cn("px-4 py-4 sm:px-5", dialogStyles.fields)}>
              <fieldset disabled={pending} className="grid min-w-0 gap-4">
                <div data-goal-field className="grid gap-1.5"><Label htmlFor="goal-title">Title</Label><Input id="goal-title" value={form.title} onChange={(e) => setForm((s) => ({ ...s, title: e.target.value }))} maxLength={160} required /></div>
                <div data-goal-field className="grid gap-1.5"><Label htmlFor="goal-desc">Description</Label><Textarea id="goal-desc" value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} maxLength={2000} /></div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {valueFields.map(({ id, key, name }) => (
                    <div key={id} data-goal-field className="grid content-start gap-1.5">
                      <Label htmlFor={id}>{name}</Label>
                      <Input id={id} type="number" min={0} max={MAX_GOAL_VALUE} step={1} value={form[key]}
                        placeholder={key === "targetValue" ? "Optional" : undefined}
                        aria-invalid={invalid?.field === key || undefined}
                        aria-describedby={invalid?.field === key ? `${id}-error` : undefined}
                        onChange={(e) => {
                          setForm((s) => ({ ...s, [key]: e.target.value }));
                          if (invalid?.field === key) setInvalid(null);
                        }} />
                      {invalid?.field === key ? <p id={`${id}-error`} role="alert" className="text-xs text-destructive">{invalid.message}</p> : null}
                    </div>
                  ))}
                  <div data-goal-field className="grid content-start gap-1.5"><Label htmlFor="goal-unit">Unit</Label><Input id="goal-unit" value={form.unit} onChange={(e) => setForm((s) => ({ ...s, unit: e.target.value }))} placeholder="e.g. pages" maxLength={40} /></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div data-goal-field className="grid gap-1.5"><Label htmlFor="goal-start">Start date</Label><Input id="goal-start" type="date" value={form.startDate} onChange={(e) => setForm((s) => ({ ...s, startDate: e.target.value }))} /></div>
                  <div data-goal-field className="grid gap-1.5"><Label htmlFor="goal-target-date">Target date</Label><Input id="goal-target-date" type="date" value={form.targetDate} onChange={(e) => setForm((s) => ({ ...s, targetDate: e.target.value }))} /></div>
                </div>
                <div data-goal-field className="grid gap-1.5"><Label htmlFor="goal-review">Review note</Label><Textarea id="goal-review" value={form.reviewNote} onChange={(e) => setForm((s) => ({ ...s, reviewNote: e.target.value }))} maxLength={2000} placeholder="Status/review notes (optional)" /></div>
                {editing ? (
                  <div data-goal-field className="grid gap-1.5"><Label htmlFor="goal-status">Status</Label>
                    <Select disabled={pending} value={form.status} onValueChange={(v) => setForm((s) => ({ ...s, status: v as GoalForm["status"] }))}>
                      <SelectTrigger id="goal-status"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="completed">Completed</SelectItem><SelectItem value="archived">Archived</SelectItem></SelectContent>
                    </Select>
                  </div>
                ) : null}
              </fieldset>
            </div>
            <div className="shrink-0 space-y-2 border-t border-border/70 px-4 py-3 sm:px-5">
              {saveError ? <p ref={errorNotice} role="alert" tabIndex={-1} className="text-sm text-destructive">{saveError}</p> : null}
              {pending ? <p role="status" className="text-sm text-muted-foreground">Saving goal…</p> : null}
              <DialogFooter className="flex-row flex-wrap justify-end">
                <DialogClose asChild><Button type="button" variant="outline" disabled={pending} className="min-h-11">Cancel</Button></DialogClose>
                <Button type="submit" disabled={pending || !form.title.trim()} className="min-h-11">{editing ? "Save" : "Create goal"}</Button>
              </DialogFooter>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
