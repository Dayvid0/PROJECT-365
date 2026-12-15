"use client";

import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarDays, CheckCircle2, Plus, Target, Trash2, Link2, TrendingUp, X } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { RowsSkeleton, StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { goalProgressPercent, goalProgressText, nextUncompletedMilestone, type Goal } from "@/domain/goals";
import { useAddGoalLink, useAddGoalProgress, useAddMilestone, useCreateGoal, useDeleteGoal, useDeleteGoalLink, useDeleteMilestone, useGoals, useToggleMilestone, useUpdateGoal } from "@/lib/hooks/use-goals";
import { useReadingBooks } from "@/lib/hooks/use-reading";
import { useJournal } from "@/lib/hooks/use-journal";
import { useFocus } from "@/lib/hooks/use-focus";
import { useFinance, useFinancePaymentMethods, useFinanceSubscriptions } from "@/lib/hooks/use-finance";
import { useTasks } from "@/lib/hooks/use-tasks";
import { useHabits } from "@/lib/hooks/use-workspace";
import { focusSecondsByDay } from "@/domain/focus";
import { FINANCE_DEFAULT_CURRENCY } from "@/domain/finance/constants";
import { formatFinanceMoney } from "@/domain/finance/format";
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

  const readingBooks = useReadingBooks(userId).data?.books ?? [];
  const journalQuery = useJournal(userId).data;
  const journalEntries = useMemo(() => journalQuery?.entries ?? [], [journalQuery]);
  const focusData = useFocus(userId).data;
  const financeData = useFinance(userId).data;
  const { habits: workspaceHabits } = useHabits(userId);
  const tasksQuery = useTasks(userId, { status: "all" }).data;
  const goalTasks = useMemo(() => tasksQuery?.tasks ?? [], [tasksQuery]);
  const subscriptionsQuery = useFinanceSubscriptions(userId).data;
  const financeSubscriptions = useMemo(() => subscriptionsQuery?.subscriptions ?? [], [subscriptionsQuery]);
  const paymentMethodsQuery = useFinancePaymentMethods(userId).data;
  const financePaymentMethods = useMemo(() => paymentMethodsQuery?.paymentMethods ?? [], [paymentMethodsQuery]);

  // Goal-link picker options: real records by name (no raw entity IDs), limited
  // to the record kinds the server accepts for each link type.
  const linkOptionsByType = useMemo<Record<string, { id: string; label: string }[]>>(() => {
    const financeCurrency = financeData?.accounts?.[0]?.currency ?? FINANCE_DEFAULT_CURRENCY;
    const recentTransactions = [...(financeData?.transactions ?? [])]
      .sort((a, b) => (b.occurredOn ?? "").localeCompare(a.occurredOn ?? ""))
      .slice(0, 100);
    return {
      habit: [...workspaceHabits]
        .filter((habit) => habit.isActive)
        .sort((a, b) => a.order - b.order)
        .map((habit) => ({ id: habit.id, label: habit.name })),
      task: [...goalTasks]
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((task) => ({ id: task.id, label: task.title })),
      journal: [...journalEntries]
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate))
        .map((entry) => ({
          id: entry.id,
          label: entry.title?.trim() ? `${entry.title} · ${entry.entryDate}` : `Journal entry · ${entry.entryDate}`,
        })),
      finance: [
        ...(financeData?.accounts ?? []).map((account) => ({ id: account.id, label: `Account · ${account.name}` })),
        ...financeSubscriptions
          .filter((subscription) => subscription.isActive)
          .map((subscription) => ({ id: subscription.id, label: `Subscription · ${subscription.name}` })),
        ...financePaymentMethods
          .filter((method) => !method.archivedAt)
          .map((method) => ({ id: method.id, label: `Payment method · ${method.name}` })),
        ...(financeData?.recurring ?? [])
          .filter((rule) => rule.isActive)
          .map((rule) => ({ id: rule.id, label: `Recurring · ${rule.name}` })),
        ...recentTransactions.map((transaction) => ({
          id: transaction.id,
          label: `Transaction · ${transaction.description || "Transaction"} · ${formatFinanceMoney(transaction.amount, financeCurrency)}${transaction.occurredOn ? ` · ${transaction.occurredOn}` : ""}`,
        })),
      ],
    };
  }, [workspaceHabits, goalTasks, journalEntries, financeData, financeSubscriptions, financePaymentMethods]);

  const linkNameById = useMemo(() => {
    const names = new Map<string, string>();
    for (const options of Object.values(linkOptionsByType)) {
      for (const option of options) {
        if (!names.has(option.id)) names.set(option.id, option.label);
      }
    }
    return names;
  }, [linkOptionsByType]);
  const [busySuggestion, setBusySuggestion] = useState<string | null>(null);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);
  const [ownTitle, setOwnTitle] = useState("");
  const [ownDeadline, setOwnDeadline] = useState("");
  const [ownLinkHabitId, setOwnLinkHabitId] = useState("none");
  const [ownError, setOwnError] = useState<string | null>(null);

  const [now] = useState(() => new Date());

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

  const progressText = goalProgressText;
  const nextMilestone = nextUncompletedMilestone;

  const groups = [
    { label: "Active", items: active },
    { label: "Completed / archived", items: done },
  ].filter((g) => g.items.length > 0);

  // Suggestions built only from records the user already has (redesign 2026-12-13).
  // Nothing is created until "Create goal" is pressed; existing titles are not duplicated.
  type GoalSuggestion = {
    id: string; chip: string; title: string; baseline: string; pct: number; note: string;
    payload: { title: string; description: string | null; targetValue: number; currentValue: number; unit: string; startDate: string; targetDate: string | null; reviewNote: string | null };
  };
  const suggestions: GoalSuggestion[] = [];
  {
    const book = [...readingBooks]
      .filter((b) => b.totalPages > b.currentPage)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (book) {
      const left = book.totalPages - book.currentPage;
      const pct = Math.round((book.currentPage / book.totalPages) * 100);
      const cutoff = new Date(now); cutoff.setDate(cutoff.getDate() - 14);
      const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
      const pages14 = (book.sessions ?? []).filter((s) => s.date >= cutoffKey).reduce((sum, s) => sum + s.pagesRead, 0);
      const pace = pages14 / 14;
      const eta = pace > 0 ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(now.getTime() + Math.ceil(left / pace) * 86_400_000)) : null;
      suggestions.push({
        id: "reading", chip: "Reading", title: `Finish ${book.title}`,
        baseline: `Page ${book.currentPage} of ${book.totalPages} · ${pct}% · ${left} pages left`, pct,
        note: eta ? `At your recent pace you'd finish around ${eta}.` : "Every session moves this forward.",
        payload: { title: `Finish ${book.title}`, description: null, targetValue: book.totalPages, currentValue: book.currentPage, unit: "pages", startDate: localDate(), targetDate: null, reviewNote: null },
      });
    }
    const streak = (() => {
      const set = new Set(journalEntries.map((e) => e.entryDate));
      const cursor = new Date(`${localDate()}T12:00:00`);
      const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (!set.has(key(cursor))) cursor.setDate(cursor.getDate() - 1);
      let n = 0;
      while (set.has(key(cursor))) { n += 1; cursor.setDate(cursor.getDate() - 1); }
      return n;
    })();
    if (streak > 0 && streak < 30) {
      suggestions.push({
        id: "journal-streak", chip: "Habit · Journal", title: "Build a 30-day journal streak",
        baseline: `${streak}-day streak now · ${30 - streak} to go`, pct: Math.round((streak / 30) * 100),
        note: "Every saved entry checks in the habit.",
        payload: { title: "Build a 30-day journal streak", description: null, targetValue: 30, currentValue: streak, unit: "days", startDate: localDate(), targetDate: null, reviewNote: null },
      });
    }
    const focusSessions = focusData?.sessions ?? [];
    const weekMinutes = Math.round(
      focusSecondsByDay(focusSessions, { endDate: localDate(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", now })
        .reduce((sum, b) => sum + b.seconds, 0) / 60,
    );
    if (weekMinutes > 0 && weekMinutes < 120) {
      const paused = focusSessions.find((s) => s.status === "paused");
      const fmtMins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
      suggestions.push({
        id: "focus-week", chip: "Focus", title: "Focus for 2 hours this week",
        baseline: `${fmtMins(weekMinutes)} this week · ${fmtMins(120 - weekMinutes)} to go`, pct: Math.round((weekMinutes / 120) * 100),
        note: paused ? `${paused.label || "A session"} is paused at ${Math.floor(paused.durationSeconds / 60)}m ${paused.durationSeconds % 60}s. Resume it first.` : "Timed sessions count toward this goal.",
        payload: { title: "Focus for 2 hours this week", description: null, targetValue: 120, currentValue: weekMinutes, unit: "minutes", startDate: localDate(), targetDate: null, reviewNote: null },
      });
    }
    const budgets = financeData?.overview?.budgetStatuses ?? [];
    const plannedTotal = budgets.reduce((sum, b) => sum + b.planned, 0);
    const spentTotal = budgets.reduce((sum, b) => sum + b.actual, 0);
    if (plannedTotal > 0) {
      const currency = financeData?.accounts[0]?.currency ?? FINANCE_DEFAULT_CURRENCY;
      const pct = Math.round((spentTotal / plannedTotal) * 100);
      const monthName = now.toLocaleString(undefined, { month: "long" });
      suggestions.push({
        id: "finance-plan", chip: "Finance · Plan", title: `Keep ${monthName} spending under ${formatFinanceMoney(plannedTotal, currency)}`,
        baseline: `${formatFinanceMoney(spentTotal, currency)} spent · ${pct}% of plan`, pct: Math.min(100, pct),
        note: "A warning only. Records are never changed for you.",
        payload: { title: `Keep ${monthName} spending under ${formatFinanceMoney(plannedTotal, currency)}`, description: null, targetValue: plannedTotal, currentValue: spentTotal, unit: currency, startDate: localDate(), targetDate: null, reviewNote: null },
      });
    }
  }
  const visibleSuggestions = suggestions.filter((s) => !goals.some((g) => g.status === "active" && g.title === s.title));

  async function createFromSuggestion(s: GoalSuggestion) {
    if (busySuggestion) return;
    setBusySuggestion(s.id);
    setSuggestionError(null);
    try {
      await create.mutateAsync(s.payload);
    } catch (error) {
      setSuggestionError(errorMessage(error));
    } finally {
      setBusySuggestion(null);
    }
  }

  async function submitOwnGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownTitle.trim()) { setOwnError("Give your goal a title first."); return; }
    setOwnError(null);
    try {
      const { goal } = await create.mutateAsync({
        title: ownTitle.trim(), description: null, targetValue: null, currentValue: 0, unit: null,
        startDate: localDate(), targetDate: ownDeadline || null, reviewNote: null,
      });
      if (ownLinkHabitId !== "none") {
        const habit = workspaceHabits.find((h) => h.id === ownLinkHabitId);
        if (habit) await addLink.mutateAsync({ goalId: goal.id, entityType: "habit", entityId: habit.id, label: habit.name });
      }
      setOwnTitle(""); setOwnDeadline(""); setOwnLinkHabitId("none");
    } catch (error) {
      setOwnError(errorMessage(error));
    }
  }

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
        <div role="status" aria-label="Loading goals" className="space-y-4">
          <StatsTilesSkeleton count={3} />
          <RowsSkeleton rows={4} />
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load goals.</p>
      ) : goals.length === 0 ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-4 py-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--accent-wash)]">
              <Target className="size-5 text-[var(--label-accent)]" />
            </span>
            <div className="min-w-48 flex-1">
              <p className="font-serif text-xl font-medium">No goals yet</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Create one to give your effort a direction.</p>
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
                  const pct = goalProgressPercent(goal);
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
                              <p className="text-xs text-muted-foreground">No linked records yet.</p>
                            ) : (
                              goal.links.map((l) => (
                                <div key={l.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                                  <span className="min-w-0 truncate"><span className="text-muted-foreground">{l.entityType}:</span> {l.label || linkNameById.get(l.entityId) || "Linked record"}</span>
                                  <Button variant="ghost" size="icon-xs" aria-label="Remove link" onClick={() => deleteLink.mutate({ goalId: goal.id, linkId: l.id })}>
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              ))
                            )}
                          </div>
                          <div className="mt-2 grid gap-2 sm:grid-cols-[140px_1fr_1fr_auto]">
                            <Select value={linkDraft[goal.id]?.entityType ?? "habit"} onValueChange={(v) => setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: v, entityId: "", label: s[goal.id]?.label ?? "" } }))}>
                              <SelectTrigger aria-label="Link type"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="habit">Habit</SelectItem>
                                <SelectItem value="task">Task</SelectItem>
                                <SelectItem value="finance">Finance</SelectItem>
                                <SelectItem value="journal">Journal</SelectItem>
                              </SelectContent>
                            </Select>
                            <Select
                              value={linkDraft[goal.id]?.entityId ?? ""}
                              onValueChange={(v) => setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: s[goal.id]?.entityType ?? "habit", entityId: v, label: s[goal.id]?.label ?? "" } }))}
                            >
                              <SelectTrigger aria-label="Record to link">
                                <SelectValue placeholder={`Choose a ${(linkDraft[goal.id]?.entityType ?? "habit").toLowerCase()}…`} />
                              </SelectTrigger>
                              <SelectContent>
                                {(linkOptionsByType[linkDraft[goal.id]?.entityType ?? "habit"] ?? []).length === 0 ? (
                                  <SelectItem value="__none" disabled>
                                    No {(linkDraft[goal.id]?.entityType ?? "habit")} records yet
                                  </SelectItem>
                                ) : (
                                  (linkOptionsByType[linkDraft[goal.id]?.entityType ?? "habit"] ?? []).map((option) => (
                                    <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>
                                  ))
                                )}
                              </SelectContent>
                            </Select>
                            <Input aria-label="Link label" placeholder="Label (optional)" value={linkDraft[goal.id]?.label ?? ""} onChange={(e) => setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: s[goal.id]?.entityType ?? "habit", entityId: s[goal.id]?.entityId ?? "", label: e.target.value } }))} />
                            <Button variant="outline" disabled={!linkDraft[goal.id]?.entityId} onClick={() => { const d = linkDraft[goal.id]; if (!d?.entityId.trim()) return; addLink.mutate({ goalId: goal.id, entityType: d.entityType, entityId: d.entityId.trim(), label: d.label.trim() || null }); setLinkDraft((s) => ({ ...s, [goal.id]: { entityType: d.entityType, entityId: "", label: "" } })); }}>Link</Button>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">Pick an existing record by name; no duplicates are created.</p>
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

      {visibleSuggestions.length > 0 ? (
        <section className="space-y-3" aria-label="Suggested goals">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-medium">Start from your own progress</h2>
            <span className="rounded-full bg-[var(--accent-wash)] px-1.5 py-0.5 text-[0.625rem] font-semibold text-[var(--label-accent)]">New</span>
          </div>
          <p className="text-sm text-muted-foreground">Suggested from what you already track. Nothing is created until you choose.</p>
          {suggestionError ? <p role="alert" className="text-sm text-destructive">{suggestionError}</p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            {visibleSuggestions.map((s) => (
              <Card key={s.id}>
                <CardContent className="space-y-3 py-5">
                  <span className="inline-block rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{s.chip}</span>
                  <p className="font-serif text-xl leading-snug font-medium">{s.title}</p>
                  <div>
                    <p className="text-sm text-muted-foreground">{s.baseline}</p>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, s.pct)}%`, backgroundColor: "#d97706" }} />
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">{s.note}</p>
                  <Button type="button" variant="outline" disabled={busySuggestion === s.id || pending} onClick={() => void createFromSuggestion(s)}>
                    {busySuggestion === s.id ? "Creating…" : "Create goal"}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <Card>
        <CardContent className="space-y-4 py-5">
          <h2 className="font-serif text-xl font-medium">Or write your own</h2>
          <form onSubmit={(event) => void submitOwnGoal(event)} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div className="grid gap-1.5">
                <Label htmlFor="own-goal-title" className="text-xs">Goal</Label>
                <Input id="own-goal-title" value={ownTitle} onChange={(e) => setOwnTitle(e.target.value)} placeholder="What do you want to achieve?" maxLength={160} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="own-goal-deadline" className="text-xs">Deadline (optional)</Label>
                <Input id="own-goal-deadline" type="date" value={ownDeadline} onChange={(e) => setOwnDeadline(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="own-goal-link" className="text-xs">Linked record</Label>
                <Select value={ownLinkHabitId} onValueChange={setOwnLinkHabitId}>
                  <SelectTrigger id="own-goal-link" className="w-full" aria-label="Linked record">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {workspaceHabits.filter((h) => h.isActive).map((h) => (
                      <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Linking reuses an existing habit, book or plan, so nothing is duplicated.</p>
              <Button type="submit" disabled={pending}>Create goal</Button>
            </div>
            {ownError ? <p role="alert" className="text-sm text-destructive">{ownError}</p> : null}
          </form>
        </CardContent>
      </Card>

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
