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
import { useArchiveEvent, useCreateEvent, useUpdateEvent } from "@/lib/hooks/use-planner";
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
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(date);
  const [eventEndDate, setEventEndDate] = useState(date);
  const [eventStart, setEventStart] = useState("");
  const [eventEnd, setEventEnd] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [eventAllDay, setEventAllDay] = useState(false);

  const range = useMemo(() => {
    if (view === "day") return { from: date, to: date };
    if (view === "week") { const s = startOfWeek(date); return { from: s, to: addDays(s, 6) }; }
    return { from: monthGridStart(date), to: monthGridEnd(date) };
  }, [view, date]);

  const { data, isLoading, isError } = usePlannerRange(userId, range.from, range.to, view, true);
  const createEvent = useCreateEvent(userId);
  const updateEvent = useUpdateEvent(userId);
  const archiveEvent = useArchiveEvent(userId);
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

  function toMinute(value: string): number | null {
    if (!value) return null;
    const [h, m] = value.split(":").map(Number);
    if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }
  function fromMinute(value: number | null): string {
    if (value == null) return "";
    const h = String(Math.floor(value / 60)).padStart(2, "0");
    const m = String(value % 60).padStart(2, "0");
    return `${h}:${m}`;
  }
  function resetEventForm(targetDate = date) {
    setEditingEventId(null);
    setEventTitle("");
    setEventDate(targetDate);
    setEventEndDate(targetDate);
    setEventStart("");
    setEventEnd("");
    setEventDescription("");
    setEventLocation("");
    setEventAllDay(false);
  }
  function openCreateEvent(targetDate = date) {
    resetEventForm(targetDate);
    setEventOpen(true);
  }
  function openEditEvent(item: PlannerItem & { kind: "event" }) {
    setEditingEventId(item.eventId);
    setEventTitle(item.title);
    setEventDate(item.startDate);
    setEventEndDate(item.endDate);
    setEventStart(fromMinute(item.startMinute));
    setEventEnd(fromMinute(item.endMinute));
    setEventDescription(item.description ?? "");
    setEventLocation(item.location ?? "");
    setEventAllDay(item.isAllDay);
    setEventOpen(true);
  }

  async function submitEvent() {
    const title = eventTitle.trim();
    if (!title) return;
    const startMinute = eventAllDay ? null : toMinute(eventStart);
    const endMinute = eventAllDay ? null : toMinute(eventEnd);
    const payload = {
      title,
      description: eventDescription.trim() || null,
      location: eventLocation.trim() || null,
      startDate: eventDate,
      endDate: eventEndDate || eventDate,
      startMinute,
      endMinute,
      isAllDay: eventAllDay || (startMinute == null && endMinute == null),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    };

    if (editingEventId) {
      await updateEvent.mutateAsync({ eventId: editingEventId, ...payload });
    } else {
      await createEvent.mutateAsync(payload);
    }
    resetEventForm(date);
    setEventOpen(false);
  }

  async function deleteEvent() {
    if (!editingEventId) return;
    if (!window.confirm("Delete this event? This removes it from the planner.")) return;
    await archiveEvent.mutateAsync(editingEventId);
    resetEventForm(date);
    setEventOpen(false);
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
            {item.kind === "event" ? (
              <button type="button" className="truncate font-medium text-left hover:underline" onClick={() => openEditEvent(item)}>
                {item.title}
              </button>
            ) : (
              <p className="truncate font-medium">{item.title}</p>
            )}
            <p className="text-muted-foreground capitalize">
              {item.kind}{item.kind === "habit" ? ` · ${item.status === 1 ? "done" : item.status === 0.5 ? "partial" : "scheduled"}` : ""}{item.startMinute != null ? ` · ${String(Math.floor(item.startMinute / 60)).padStart(2, "0")}:${String(item.startMinute % 60).padStart(2, "0")}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {item.kind === "task" ? <Button variant="ghost" size="sm" onClick={() => void rescheduleTask(item.taskId)}>Move</Button> : null}
            {item.kind === "task" ? <Link href={`/app/focus?linkedEntityType=task&linkedEntityId=${encodeURIComponent(item.taskId)}&label=${encodeURIComponent(item.title)}`} className="text-muted-foreground hover:text-foreground underline">Focus</Link> : null}
            {item.kind === "task" ? <Link href={`/app/tasks/${item.taskId}`} className="text-muted-foreground hover:text-foreground underline">Open</Link> : null}
            {item.kind === "event" ? <Button variant="ghost" size="sm" onClick={() => openEditEvent(item)}>Edit</Button> : null}
            {item.kind === "habit" ? <Link href="/app/habits" className="text-muted-foreground hover:text-foreground underline">Open</Link> : null}
          </div>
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
        <Button onClick={() => openCreateEvent(date)}><Plus className="size-4" /> Add event</Button>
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

      <Dialog open={eventOpen} onOpenChange={(open) => { setEventOpen(open); if (!open) resetEventForm(date); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingEventId ? "Edit event" : "New event"}</DialogTitle>
            <DialogDescription>{editingEventId ? "Update or delete this calendar event." : "Create a one-off calendar event."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="event-title">Title</Label><Input id="event-title" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} maxLength={160} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="event-date">Start date</Label><Input id="event-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="event-end-date">End date</Label><Input id="event-end-date" type="date" value={eventEndDate} onChange={(e) => setEventEndDate(e.target.value)} /></div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={eventAllDay} onChange={(e) => setEventAllDay(e.target.checked)} /> All day</label>
            {!eventAllDay ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5"><Label htmlFor="event-start">Start time</Label><Input id="event-start" type="time" value={eventStart} onChange={(e) => setEventStart(e.target.value)} /></div>
                <div className="grid gap-1.5"><Label htmlFor="event-end">End time</Label><Input id="event-end" type="time" value={eventEnd} onChange={(e) => setEventEnd(e.target.value)} /></div>
              </div>
            ) : null}
            <div className="grid gap-1.5"><Label htmlFor="event-location">Location (optional)</Label><Input id="event-location" value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} maxLength={200} /></div>
            <div className="grid gap-1.5"><Label htmlFor="event-description">Description (optional)</Label><Input id="event-description" value={eventDescription} onChange={(e) => setEventDescription(e.target.value)} maxLength={2000} /></div>
          </div>
          <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
            <div>
              {editingEventId ? <Button variant="destructive" onClick={() => void deleteEvent()} disabled={archiveEvent.isPending}>Delete event</Button> : null}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setEventOpen(false); resetEventForm(date); }}>Cancel</Button>
              <Button onClick={() => void submitEvent()} disabled={createEvent.isPending || updateEvent.isPending || !eventTitle.trim()}>
                {editingEventId ? "Save event" : "Create event"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
