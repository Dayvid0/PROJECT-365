"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PlannerItem } from "@/domain/planner";
import { useCreateEvent } from "@/lib/hooks/use-planner";
import { usePlannerRange } from "@/lib/hooks/use-planner";
import { useUpdateTask } from "@/lib/hooks/use-tasks";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function startOfWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay();
  const diff = (day + 6) % 7; // Monday start
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}
function startOfMonth(date: string): string { return date.slice(0, 7) + "-01"; }
function endOfMonth(date: string): string {
  const [y, m] = date.slice(0, 7).split("-").map(Number);
  const d = new Date(Date.UTC(y!, m!, 0));
  return d.toISOString().slice(0, 10);
}
function monthGridStart(date: string): string { return startOfWeek(startOfMonth(date)); }
function monthGridEnd(date: string): string {
  const end = endOfMonth(date);
  const d = new Date(`${end}T00:00:00Z`);
  const day = d.getUTCDay();
  const diff = (7 - ((day + 6) % 7) - 1 + 7) % 7;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

type View = "month" | "week" | "day";

export function PlannerClient() {
  const userId = useWorkspaceUserId();
  const router = useRouter();
  const params = useSearchParams();
  const view = (params.get("view") as View) || "week";
  const date = params.get("date") || localDateKey();
  const [eventOpen, setEventOpen] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(date);
  const [eventStart, setEventStart] = useState("");
  const [eventEnd, setEventEnd] = useState("");

  const range = useMemo(() => {
    if (view === "day") return { from: date, to: date };
    if (view === "week") { const s = startOfWeek(date); return { from: s, to: addDays(s, 6) }; }
    return { from: monthGridStart(date), to: monthGridEnd(date) };
  }, [view, date]);

  const { data, isLoading, isError } = usePlannerRange(userId, range.from, range.to, view, true);
  const createEvent = useCreateEvent(userId);
  const updateTask = useUpdateTask(userId);

  function setParam(next: Partial<{ view: View; date: string }>) {
    const sp = new URLSearchParams(params.toString());
    if (next.view) sp.set("view", next.view);
    if (next.date) sp.set("date", next.date);
    router.push(`/app/planner?${sp.toString()}`);
  }

  function navigate(dir: -1 | 1) {
    if (view === "day") setParam({ date: addDays(date, dir) });
    else if (view === "week") setParam({ date: addDays(date, dir * 7) });
    else {
      const [y, m] = date.slice(0, 7).split("-").map(Number);
      const next = new Date(Date.UTC(y!, (m! - 1) + dir, 1));
      setParam({ date: next.toISOString().slice(0, 10) });
    }
  }

  const days = useMemo(() => {
    const out: string[] = [];
    let c = range.from;
    while (c <= range.to) { out.push(c); c = addDays(c, 1); }
    return out;
  }, [range]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, PlannerItem[]>();
    for (const item of data?.items ?? []) {
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    }
    return map;
  }, [data?.items]);

  async function submitEvent() {
    const title = eventTitle.trim();
    if (!title) return;
    const startMinute = eventStart ? (() => { const [h, m] = eventStart.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); })() : null;
    const endMinute = eventEnd ? (() => { const [h, m] = eventEnd.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); })() : null;
    await createEvent.mutateAsync({
      title,
      startDate: eventDate,
      endDate: eventDate,
      startMinute,
      endMinute,
      isAllDay: startMinute == null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    setEventTitle(""); setEventStart(""); setEventEnd(""); setEventOpen(false);
  }

  async function rescheduleTask(taskId: string) {
    const next = window.prompt("Reschedule to (YYYY-MM-DD):", date);
    if (!next) return;
    await updateTask.mutateAsync({ taskId, scheduledOn: next });
  }

  function renderItem(item: PlannerItem) {
    const tone = item.kind === "task" ? "border-l-blue-500" : item.kind === "event" ? "border-l-amber-500" : "border-l-emerald-500";
    return (
      <div key={item.key} className={cn("rounded-md border border-border border-l-4 bg-card px-2 py-1.5 text-xs", tone)}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{item.title}</p>
            <p className="text-muted-foreground capitalize">
              {item.kind}{item.kind === "habit" ? ` · ${item.status === 1 ? "done" : item.status === 0.5 ? "partial" : "scheduled"}` : ""}{item.startMinute != null ? ` · ${String(Math.floor(item.startMinute / 60)).padStart(2, "0")}:${String(item.startMinute % 60).padStart(2, "0")}` : ""}
            </p>
          </div>
          {item.kind === "task" ? <Button variant="ghost" size="sm" onClick={() => void rescheduleTask(item.taskId)}>Move</Button> : null}
          {item.kind === "task" ? <Link href={`/app/tasks/${item.taskId}`} className="text-muted-foreground hover:text-foreground underline">Open</Link> : null}
          {item.kind === "habit" ? <Link href="/app/habits" className="text-muted-foreground hover:text-foreground underline">Open</Link> : null}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>PLAN YOUR TIME</span>
          <h1 className={styles.title}>Planner</h1>
          <p className={styles.subtitle}>Tasks, events, and habit projections in one calendar. Habit projections are read-only here.</p>
        </div>
        <Button onClick={() => { setEventDate(date); setEventOpen(true); }}><Plus className="size-4" /> Add event</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Previous" onClick={() => navigate(-1)}><ChevronLeft className="size-4" /></Button>
        <Button variant="outline" onClick={() => setParam({ date: localDateKey() })}>Today</Button>
        <Button variant="outline" size="icon" aria-label="Next" onClick={() => navigate(1)}><ChevronRight className="size-4" /></Button>
        <div className="ml-2 text-sm font-medium">{view === "month" ? date.slice(0, 7) : view === "week" ? `${range.from} – ${range.to}` : date}</div>
        <div className="ml-auto flex gap-2">
          {(["month", "week", "day"] as View[]).map((v) => (
            <Button key={v} variant={view === v ? "secondary" : "outline"} onClick={() => setParam({ view: v })} className="capitalize">{v}</Button>
          ))}
        </div>
      </div>

      {isLoading ? <div className="h-64 animate-pulse rounded-lg bg-muted" /> : isError ? <p className="text-sm text-destructive">Could not load planner.</p> : (
        <div className={cn("grid gap-3", view === "month" ? "sm:grid-cols-2 lg:grid-cols-7" : view === "week" ? "lg:grid-cols-7" : "grid-cols-1")}>
          {days.map((day) => {
            const items = itemsByDate.get(day) ?? [];
            return (
              <Card key={day} className={cn("border-border bg-card min-h-28", day === localDateKey() && "ring-1 ring-primary/40")}>
                <CardHeader className="p-3 pb-2">
                  <CardTitle className="text-xs font-medium">{day}</CardTitle>
                  <CardDescription className="text-[11px]">{items.length} item{items.length === 1 ? "" : "s"}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 p-3 pt-0">
                  {items.slice(0, view === "month" ? 4 : 20).map(renderItem)}
                  {items.length > (view === "month" ? 4 : 20) ? <p className="text-[11px] text-muted-foreground">+{items.length - (view === "month" ? 4 : 20)} more</p> : null}
                  {items.length === 0 ? <p className="text-[11px] text-muted-foreground">No items</p> : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">Overlaps are allowed and shown as warnings in a future pass; timed conflicts are not blocked.</p>

      <Dialog open={eventOpen} onOpenChange={setEventOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New event</DialogTitle>
            <DialogDescription>Create a one-off calendar event.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="event-title">Title</Label><Input id="event-title" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="event-date">Date</Label><Input id="event-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="event-start">Start</Label><Input id="event-start" type="time" value={eventStart} onChange={(e) => setEventStart(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="event-end">End</Label><Input id="event-end" type="time" value={eventEnd} onChange={(e) => setEventEnd(e.target.value)} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEventOpen(false)}>Cancel</Button>
            <Button onClick={() => void submitEvent()} disabled={createEvent.isPending}>Create event</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
