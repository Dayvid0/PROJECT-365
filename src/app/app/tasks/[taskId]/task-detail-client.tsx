"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, CheckCircle2, Circle, Timer } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Task, TaskEvent } from "@/domain/tasks";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { useArchiveTask, useCreateTask, useTask, useTasks, useUpdateTask } from "@/lib/hooks/use-tasks";
import { elapsedFocusSeconds, focusWorkSeconds } from "@/domain/focus";
import { useFocus } from "@/lib/hooks/use-focus";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

function localDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtFocusSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function TaskDetailClient({ taskId }: { taskId: string }) {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useTask(userId, taskId);
  const task = data?.task;
  const subtasks = useTasks(userId, { parentId: taskId, includeArchived: "1", status: "all", limit: 100 });
  const events = useQuery({
    queryKey: ["workspace", userId, "tasks", "detail", taskId, "events"],
    queryFn: () => apiFetch<{ events: TaskEvent[] }>(`/api/workspace/tasks/${encodeURIComponent(taskId)}/events`, scopedRequest(userId)),
    networkMode: "always",
  });
  const updateTask = useUpdateTask(userId);
  const createTask = useCreateTask(userId);
  const archiveTask = useArchiveTask(userId);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const focus = useFocus(userId);
  const linkedFocusSessions = (focus.data?.sessions ?? []).filter((s) => s.linkedEntityType === "task" && s.linkedEntityId === taskId);
  const hasRunningLinked = linkedFocusSessions.some((s) => s.status === "running" && s.kind === "focus");
  const [focusNow, setFocusNow] = useState(() => new Date());
  useEffect(() => {
    if (!hasRunningLinked) return;
    const t = setInterval(() => setFocusNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [hasRunningLinked]);
  const focusSeconds = linkedFocusSessions.reduce((sum, s) => sum + focusWorkSeconds(s, hasRunningLinked ? focusNow : new Date()), 0);

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading task" className="space-y-4">
        <Skeleton className="h-8 w-64" aria-hidden="true" />
        <Skeleton className="h-4 w-96 max-w-full" aria-hidden="true" />
        <Skeleton className="h-56 rounded-xl" aria-hidden="true" />
        <Skeleton className="h-40 rounded-xl" aria-hidden="true" />
      </div>
    );
  }
  if (isError || !task) return <p className="text-sm text-destructive">Could not load task.</p>;

  const subtaskItems = subtasks.data?.tasks ?? [];
  const doneCount = subtaskItems.filter((t) => t.status === "completed" && !t.archivedAt).length;
  const totalCount = subtaskItems.filter((t) => t.status !== "cancelled" && !t.archivedAt).length;

  async function addSubtask() {
    const title = subtaskTitle.trim();
    if (!title) return;
    await createTask.mutateAsync({ title, parentTaskId: taskId });
    setSubtaskTitle("");
  }

  async function toggle(t: Task) {
    await updateTask.mutateAsync({ taskId: t.id, action: t.status === "completed" ? "reopen" : "complete" });
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <div className="space-y-3">
        <Link href="/app/tasks" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Back to tasks</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className={styles.eyebrow}>TASK</span>
            <h1 className={styles.title}>{task.title}</h1>
            <p className={styles.subtitle}>{task.notes || "No notes."}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void updateTask.mutateAsync({ taskId: task.id, action: task.status === "completed" ? "reopen" : "complete" })}>
              {task.status === "completed" ? "Reopen" : "Complete"}
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/app/focus?linkedEntityType=task&linkedEntityId=${encodeURIComponent(task.id)}&label=${encodeURIComponent(task.title)}`}><Timer className="size-4" /> Start focus</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/app/planner?view=day&date=${encodeURIComponent(task.scheduledOn ?? task.dueOn ?? localDateKey())}`}><CalendarDays className="size-4" /> Plan</Link>
            </Button>
            <Button variant="outline" onClick={() => void archiveTask.mutateAsync(task.id)}>Archive</Button>
          </div>
        </div>
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>Status, schedule, and metadata.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Status:</span> <span className="capitalize">{task.status.replace("_", " ")}</span></div>
          <div><span className="text-muted-foreground">Priority:</span> <span className="capitalize">{task.priority}</span></div>
          <div><span className="text-muted-foreground">Energy:</span> <span className="capitalize">{task.energy}</span></div>
          <div><span className="text-muted-foreground">Due:</span> {task.dueOn ?? "—"}</div>
          <div><span className="text-muted-foreground">Scheduled:</span> {task.scheduledOn ?? "—"}</div>
          <div><span className="text-muted-foreground">Time:</span> {task.startMinute != null ? `${String(Math.floor(task.startMinute / 60)).padStart(2, "0")}:${String(task.startMinute % 60).padStart(2, "0")}` : "—"}{task.endMinute != null ? `–${String(Math.floor(task.endMinute / 60)).padStart(2, "0")}:${String(task.endMinute % 60).padStart(2, "0")}` : ""}</div>
          <div className="sm:col-span-2 flex flex-wrap gap-2">{task.tags.length ? task.tags.map((tag) => <Badge key={tag} variant="secondary">#{tag}</Badge>) : <span className="text-muted-foreground">No tags</span>}</div>
          {task.recurrenceRuleId ? <div className="sm:col-span-2 text-muted-foreground">Part of a recurring series (rule: {task.recurrenceRuleId}).</div> : null}
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Timer className="size-4" /> Focus</CardTitle>
          <CardDescription>Focused work time on this task (excludes breaks/cancelled). Sessions do not auto-complete tasks.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-2xl font-semibold">{fmtFocusSeconds(focusSeconds)}</p>
              <p className="text-xs text-muted-foreground">{linkedFocusSessions.length} linked session{linkedFocusSessions.length === 1 ? "" : "s"}</p>
            </div>
            <Button variant="outline" asChild>
              <Link href={`/app/focus?linkedEntityType=task&linkedEntityId=${encodeURIComponent(task.id)}&label=${encodeURIComponent(task.title)}`}><Timer className="size-4" /> Start focus</Link>
            </Button>
          </div>
          {linkedFocusSessions.length > 0 ? (
            <div className="space-y-2">
              {linkedFocusSessions.slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{s.label || (s.kind === "break" ? "Break" : "Focus session")}</p>
                    <p className="text-[11px] text-muted-foreground">{new Date(s.startedAt).toLocaleString()} · {s.status}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{fmtFocusSeconds(elapsedFocusSeconds(s, hasRunningLinked ? focusNow : new Date()))}{s.kind === "break" ? " (break)" : ""}{s.status === "cancelled" ? " (cancelled)" : ""}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted-foreground">No focus sessions linked to this task yet.</p>}
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle>Subtasks</CardTitle>
          <CardDescription>{totalCount > 0 ? `${doneCount} of ${totalCount} completed` : "Break this task into smaller steps."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input value={subtaskTitle} onChange={(e) => setSubtaskTitle(e.target.value)} placeholder="Add a subtask" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addSubtask(); } }} />
            <Button onClick={() => void addSubtask()} disabled={createTask.isPending}>Add</Button>
          </div>
          <div className="space-y-2">
            {subtaskItems.map((sub) => (
              <div key={sub.id} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={sub.status === "completed" ? `Reopen ${sub.title}` : `Complete ${sub.title}`} onClick={() => void toggle(sub)}>
                  {sub.status === "completed" ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}
                </button>
                <Link href={`/app/tasks/${sub.id}`} className={cn("flex-1 text-sm hover:underline", sub.status === "completed" && "text-muted-foreground line-through")}>{sub.title}</Link>
                <span className="text-xs capitalize text-muted-foreground">{sub.status.replace("_", " ")}</span>
              </div>
            ))}
            {subtaskItems.length === 0 ? <p className="text-sm text-muted-foreground">No subtasks.</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle>Activity</CardTitle>
          <CardDescription>Recent changes to this task.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {(events.data?.events ?? []).slice(0, 20).map((event) => (
            <div key={event.id} className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-b-0">
              <div>
                <span className="font-medium capitalize">{event.kind.replaceAll("_", " ")}</span>
                {event.fromValue || event.toValue ? <span className="text-muted-foreground"> — {event.fromValue ?? "—"} → {event.toValue ?? "—"}</span> : null}
              </div>
              <span className="text-xs text-muted-foreground">{new Date(event.occurredAt).toLocaleString()}</span>
            </div>
          ))}
          {(events.data?.events ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No activity yet.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
