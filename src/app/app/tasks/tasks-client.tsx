"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Archive, CalendarDays, CheckCircle2, Circle, Plus, Search, Timer } from "lucide-react";
import { toast } from "sonner";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Task, TaskPriority, TaskEnergy, TaskStatus } from "@/domain/tasks";
import { TASK_ENERGIES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";
import { useArchiveTask, useCreateRecurrenceRule, useCreateTask, useTasks, useUpdateTask } from "@/lib/hooks/use-tasks";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import { PageHeader } from "@/components/ui/page-header";

const subscribeNoop = () => () => {};
function localDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

type StatusFilter = "active" | "all" | TaskStatus;

interface TaskFormState {
  title: string;
  notes: string;
  priority: TaskPriority;
  energy: TaskEnergy;
  dueOn: string;
  scheduledOn: string;
  startTime: string;
  endTime: string;
  tags: string;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  recurrenceInterval: string;
  recurrenceWeekdays: string;
  recurrenceEndsOn: string;
}

const emptyForm: TaskFormState = {
  title: "", notes: "", priority: "medium", energy: "medium", dueOn: "", scheduledOn: "",
  startTime: "", endTime: "", tags: "", recurrence: "none", recurrenceInterval: "1", recurrenceWeekdays: "", recurrenceEndsOn: "",
};

function toMinute(value: string): number | null {
  if (!value) return null;
  const parts = value.split(":").map(Number);
  const h = parts[0];
  const m = parts[1];
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}
function fromMinute(value: number | null): string {
  if (value == null) return "";
  const h = String(Math.floor(value / 60)).padStart(2, "0");
  const m = String(value % 60).padStart(2, "0");
  return `${h}:${m}`;
}
function parseTags(value: string): string[] {
  return value.split(",").map((t) => t.trim()).filter(Boolean);
}
function parseWeekdays(value: string): number[] {
  return value
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t !== "")
    .map((t) => Number(t))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}

function bucket(task: Task, today: string): "overdue" | "today" | "upcoming" | "unscheduled" | "completed" {
  if (task.status === "completed" || task.status === "cancelled") return "completed";
  const date = task.scheduledOn ?? task.dueOn;
  if (!date) return "unscheduled";
  if (date < today) return "overdue";
  if (date === today) return "today";
  return "upcoming";
}

export function TasksClient() {
  const userId = useWorkspaceUserId();
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const today = localDateKey();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [priorityFilter, setPriorityFilter] = useState<"all" | TaskPriority>("all");
  const [energyFilter, setEnergyFilter] = useState<"all" | TaskEnergy>("all");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [form, setForm] = useState<TaskFormState>(emptyForm);

  const { data, isLoading, isError } = useTasks(userId, {
    status: statusFilter === "active" || statusFilter === "all" ? "all" : statusFilter,
    includeArchived: includeArchived ? "1" : "0",
    q: query.trim() || undefined,
    limit: 200,
  });
  const createTask = useCreateTask(userId);
  const updateTask = useUpdateTask(userId);
  const archiveTask = useArchiveTask(userId);
  const createRule = useCreateRecurrenceRule(userId);

  const tasks = useMemo(() => {
    let list = data?.tasks ?? [];
    if (statusFilter === "active") list = list.filter((t) => t.status === "pending" || t.status === "in_progress");
    if (priorityFilter !== "all") list = list.filter((t) => t.priority === priorityFilter);
    if (energyFilter !== "all") list = list.filter((t) => t.energy === energyFilter);
    return list;
  }, [data?.tasks, statusFilter, priorityFilter, energyFilter]);

  const groups = useMemo(() => {
    const g: Record<string, Task[]> = { overdue: [], today: [], upcoming: [], unscheduled: [], completed: [] };
    for (const t of tasks) {
      const key = bucket(t, today);
      (g[key] ??= []).push(t);
    }
    return g;
  }, [tasks, today]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, scheduledOn: today });
    setDialogOpen(true);
  }
  function openEdit(task: Task) {
    setEditing(task);
    setForm({
      title: task.title, notes: task.notes ?? "", priority: task.priority, energy: task.energy,
      dueOn: task.dueOn ?? "", scheduledOn: task.scheduledOn ?? "",
      startTime: fromMinute(task.startMinute), endTime: fromMinute(task.endMinute),
      tags: task.tags.join(", "), recurrence: "none", recurrenceInterval: "1", recurrenceWeekdays: "", recurrenceEndsOn: "",
    });
    setDialogOpen(true);
  }

  async function submit() {
    if (!form.title.trim()) { toast.error("Title is required"); return; }
    const startMinute = toMinute(form.startTime);
    const endMinute = toMinute(form.endTime);
    if (startMinute != null && endMinute != null && endMinute <= startMinute) {
      toast.error("End time must be after start time"); return;
    }
    const tags = parseTags(form.tags);

    if (!editing && form.recurrence !== "none") {
      const weekdays = parseWeekdays(form.recurrenceWeekdays);
      if (form.recurrence === "weekly" && weekdays.length === 0) {
        toast.error("Select at least one weekday for a weekly recurrence");
        return;
      }
      await createRule.mutateAsync({
        title: form.title.trim(),
        notes: form.notes.trim() || null,
        priority: form.priority,
        energy: form.energy,
        startMinute,
        endMinute,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        dueOffsetDays: form.dueOn && form.scheduledOn ? Math.round((new Date(form.dueOn + "T00:00:00Z").getTime() - new Date(form.scheduledOn + "T00:00:00Z").getTime()) / 86400000) : null,
        frequency: form.recurrence,
        interval: Math.max(1, Number(form.recurrenceInterval) || 1),
        weekdays,
        startsOn: form.scheduledOn || form.dueOn || today,
        endsOn: form.recurrenceEndsOn || null,
        tags,
      });
      setDialogOpen(false);
      return;
    }

    const payload = {
      title: form.title.trim(),
      notes: form.notes.trim() || null,
      priority: form.priority,
      energy: form.energy,
      dueOn: form.dueOn || null,
      scheduledOn: form.scheduledOn || null,
      startMinute,
      endMinute,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      tags,
    };

    if (editing) {
      await updateTask.mutateAsync({ taskId: editing.id, ...payload });
      toast.success("Task updated");
    } else {
      await createTask.mutateAsync(payload);
    }
    setDialogOpen(false);
  }

  async function toggleComplete(task: Task) {
    const action = task.status === "completed" ? "reopen" : "complete";
    await updateTask.mutateAsync({ taskId: task.id, action });
    if (action === "complete") {
      celebrateCompletion({ emoji: "🎉", label: `Task completed: ${task.title}` });
      // QA D10: under the default Active filter the row leaves the list at
      // once; offer Undo so completion never reads like deletion.
      toast.success("Task completed", {
        action: {
          label: "Undo",
          onClick: () => {
            void updateTask.mutateAsync({ taskId: task.id, action: "reopen" }).catch(() => {
              toast.error("Could not reopen task");
            });
          },
        },
      });
    }
  }

  function renderTask(task: Task) {
    const done = task.status === "completed";
    return (
      <div key={task.id} className={cn("flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2.5", styles.row)}>
        <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground" aria-label={done ? `Reopen ${task.title}` : `Complete ${task.title}`} onClick={() => void toggleComplete(task)}>
          {done ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}
        </button>
        <div className="min-w-0 flex-1">
          <Link href={`/app/tasks/${task.id}`} className={cn("block truncate text-sm font-semibold hover:underline", done && "text-muted-foreground line-through")}>
            {task.title}
          </Link>
          <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
            {task.dueOn ? <span>Due {task.dueOn}</span> : null}
            {task.scheduledOn ? <span>Planned {task.scheduledOn}</span> : null}
            {task.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}
          </div>
        </div>
        <Badge variant="secondary" className="hidden sm:inline-flex capitalize">{task.priority}</Badge>
        <Button variant="ghost" size="icon" aria-label={`Start focus for ${task.title}`} asChild>
          <Link href={`/app/focus?linkedEntityType=task&linkedEntityId=${encodeURIComponent(task.id)}&label=${encodeURIComponent(task.title)}`}><Timer className="size-4" /></Link>
        </Button>
        <Button variant="ghost" size="icon" aria-label={`Plan ${task.title}`} asChild>
          <Link href={`/app/planner?view=day&date=${encodeURIComponent(task.scheduledOn ?? task.dueOn ?? today)}`}><CalendarDays className="size-4" /></Link>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => openEdit(task)}>Edit</Button>
        <Button variant="ghost" size="icon" aria-label={`Archive ${task.title}`} onClick={() => void archiveTask.mutateAsync(task.id)}><Archive className="size-4" /></Button>
      </div>
    );
  }

  function section(title: string, items: Task[]) {
    if (items.length === 0) return null;
    return (
      <section className="space-y-2">
        <h2 className={styles.sectionLabel}>{title} ({items.length})</h2>
        {items.map(renderTask)}
      </section>
    );
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <PageHeader
        eyebrow="GET THINGS DONE"
        title="Tasks"
        description="Tasks are actions you complete. Habits track consistency over time."
        actions={<Button onClick={openCreate}><Plus className="size-4" /> Add task</Button>}
      />

      <div className="space-y-3">
        <div className={cn("flex max-w-md items-center gap-2", styles.actions)}>
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Search tasks" placeholder="Search tasks" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Status filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className="h-9 w-[calc(50%-0.25rem)] min-w-0 rounded-md border border-input bg-input/20 px-2 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 sm:w-40">
            <option value="active">Active</option>
            <option value="all">All statuses</option>
            {TASK_STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
          </select>
          <select aria-label="Priority filter" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as "all" | TaskPriority)} className="h-9 w-[calc(50%-0.25rem)] min-w-0 rounded-md border border-input bg-input/20 px-2 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 sm:w-36">
            <option value="all">All priorities</option>
            {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label="Energy filter" value={energyFilter} onChange={(e) => setEnergyFilter(e.target.value as "all" | TaskEnergy)} className="h-9 w-[calc(50%-0.25rem)] min-w-0 rounded-md border border-input bg-input/20 px-2 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 sm:w-36">
            <option value="all">All energy</option>
            {TASK_ENERGIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <Button variant={includeArchived ? "secondary" : "outline"} className="h-9" onClick={() => setIncludeArchived((v) => !v)}>
            {includeArchived ? "Hide archived" : "Show archived"}
          </Button>
        </div>
      </div>

      {!hydrated || isLoading ? (
        <div role="status" aria-label="Loading tasks"><RowsSkeleton rows={6} /></div>
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load tasks. Refresh to retry.</p>
      ) : tasks.length === 0 ? (
        <Card className="border-border bg-card">
          <CardHeader className="items-center text-center">
            <CheckCircle2 className="size-10 text-muted-foreground" />
            <CardTitle>No tasks yet</CardTitle>
            <CardDescription>Create a task for something you need to do. For repeating consistency, use Habits.</CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-2">
            <Button onClick={openCreate}>Create a task</Button>
            <Button variant="outline" asChild><Link href="/app/habits">Go to Habits</Link></Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {section("Overdue", groups.overdue ?? [])}
          {section("Today", groups.today ?? [])}
          {section("Upcoming", groups.upcoming ?? [])}
          {section("Unscheduled", groups.unscheduled ?? [])}
          {section("Completed / cancelled", groups.completed ?? [])}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit task" : "New task"}</DialogTitle>
            <DialogDescription>{editing ? "Update this task." : "Create a task. For repeating consistency, create a habit instead."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="task-title">Title <span className="text-destructive">*</span></Label><Input id="task-title" required aria-required="true" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={160} /></div>
            <div className="grid gap-1.5"><Label htmlFor="task-notes">Notes</Label><Textarea id="task-notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} maxLength={4000} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="task-priority">Priority</Label><select id="task-priority" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))} className="h-7 w-full min-w-0 rounded-md border border-input bg-input/20 px-2 py-0.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 md:text-xs/relaxed">{TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select></div>
              <div className="grid gap-1.5"><Label htmlFor="task-energy">Energy</Label><select id="task-energy" value={form.energy} onChange={(e) => setForm((f) => ({ ...f, energy: e.target.value as TaskEnergy }))} className="h-7 w-full min-w-0 rounded-md border border-input bg-input/20 px-2 py-0.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 md:text-xs/relaxed">{TASK_ENERGIES.map((p) => <option key={p} value={p}>{p}</option>)}</select></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="task-due">Due date</Label><Input id="task-due" type="date" value={form.dueOn} onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))} /></div>
              <div className="grid gap-1.5"><Label htmlFor="task-scheduled">Scheduled date</Label><Input id="task-scheduled" type="date" value={form.scheduledOn} onChange={(e) => setForm((f) => ({ ...f, scheduledOn: e.target.value }))} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="task-start">Start time</Label><Input id="task-start" type="time" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))} /></div>
              <div className="grid gap-1.5"><Label htmlFor="task-end">End time</Label><Input id="task-end" type="time" value={form.endTime} onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))} /></div>
            </div>
            <div className="grid gap-1.5"><Label htmlFor="task-tags">Tags (comma separated)</Label><Input id="task-tags" value={form.tags} onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))} placeholder="work, admin" /></div>

            {!editing ? (
              <div className="space-y-3 rounded-md border border-border p-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="task-recurrence">Recurrence</Label>
                  <select id="task-recurrence" value={form.recurrence} onChange={(e) => setForm((f) => ({ ...f, recurrence: e.target.value as TaskFormState["recurrence"] }))} className="h-7 w-full min-w-0 rounded-md border border-input bg-input/20 px-2 py-0.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 md:text-xs/relaxed">
                    <option value="none">No recurrence</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
                {form.recurrence !== "none" ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="grid gap-1.5"><Label htmlFor="task-rec-interval">Interval</Label><Input id="task-rec-interval" type="number" min={1} max={365} value={form.recurrenceInterval} onChange={(e) => setForm((f) => ({ ...f, recurrenceInterval: e.target.value }))} /></div>
                      <div className="grid gap-1.5"><Label htmlFor="task-rec-ends">Ends on (optional)</Label><Input id="task-rec-ends" type="date" value={form.recurrenceEndsOn} onChange={(e) => setForm((f) => ({ ...f, recurrenceEndsOn: e.target.value }))} /></div>
                    </div>
                    {form.recurrence === "weekly" ? (
                      <div className="grid gap-1.5">
                        <Label htmlFor="task-rec-weekdays">Weekdays (0=Sun..6=Sat, comma separated) <span className="text-destructive">*</span></Label>
                        <Input id="task-rec-weekdays" required aria-required="true" value={form.recurrenceWeekdays} onChange={(e) => setForm((f) => ({ ...f, recurrenceWeekdays: e.target.value }))} placeholder="1,3,5" />
                        <p className="text-xs text-muted-foreground">Required for weekly recurrence. Example: 1,3,5 for Mon/Wed/Fri.</p>
                      </div>
                    ) : null}
                    <p className="text-xs text-muted-foreground">Creates real task occurrences (up to 12 months ahead). Editing the series is done from the recurrence rule later.</p>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => void submit()} disabled={createTask.isPending || updateTask.isPending || createRule.isPending || !form.title.trim() || (!editing && form.recurrence === "weekly" && parseWeekdays(form.recurrenceWeekdays).length === 0)}>
              {editing ? "Save changes" : form.recurrence !== "none" ? "Create recurring task" : "Create task"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
