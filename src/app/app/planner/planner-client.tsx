"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  ExternalLink,
  MoveRight,
  Pencil,
  Plus,
  Timer,
} from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { CalendarSkeleton } from "@/components/ui/page-skeletons";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PlannerItem } from "@/domain/planner";
import { useArchiveEvent, useCreateEvent, useUpdateEvent } from "@/lib/hooks/use-planner";
import { usePlannerRange } from "@/lib/hooks/use-planner";
import { useUpdateTask } from "@/lib/hooks/use-tasks";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import planner from "./planner.module.css";
import { CALENDAR_PREVIEW_LIMIT, plannerDayGroups } from "./planner-day";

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

function fmtMonthDay(dateKey: string): { weekday: string; day: string } {
  const d = new Date(`${dateKey}T12:00:00`);
  return {
    weekday: new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(d),
    day: new Intl.DateTimeFormat(undefined, { day: "numeric" }).format(d),
  };
}

function fmtLongDate(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(`${dateKey}T12:00:00`));
}

function fmtRange(from: string, to: string): string {
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const startText = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(start);
  const endText = new Intl.DateTimeFormat(undefined, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" }).format(end);
  return `${startText} – ${endText}`;
}

function fmtTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")}${suffix}`;
}

function itemTimeLabel(item: PlannerItem): string {
  if (item.isAllDay || item.startMinute == null) return "All day";
  return item.endMinute != null
    ? `${fmtTime(item.startMinute)} – ${fmtTime(item.endMinute)}`
    : fmtTime(item.startMinute);
}

function itemStatus(item: PlannerItem): string {
  if (item.kind === "task") {
    return item.status === "completed"
      ? "Completed"
      : item.status === "cancelled"
        ? "Cancelled"
        : "Open task";
  }
  if (item.kind === "habit") {
    return item.status === 1 ? "Complete" : item.status === 0.5 ? "Partial" : "Not checked in";
  }
  return "Event";
}

function isTimed(item: PlannerItem): item is PlannerItem & { startMinute: number; endMinute: number } {
  return !item.isAllDay && item.startMinute != null && item.endMinute != null;
}

function isAllDay(item: PlannerItem): boolean { return item.isAllDay || item.startMinute == null; }

/**
 * Preview-only dedupe for calendar cells: identical kind+title+time records
 * (e.g. a duplicated launch event) render once in the cell preview. The
 * complete day list dialog still shows every record separately.
 */
function dedupePreview(items: PlannerItem[]): PlannerItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.kind}:${item.title}:${item.startMinute ?? "day"}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function countLabel(count: number, noun: string): string { return `${count} ${noun}${count === 1 ? "" : "s"}`; }

type View = "month" | "week" | "day";

export function PlannerClient() {
  const userId = useWorkspaceUserId();
  const router = useRouter();
  const params = useSearchParams();
  const view = (params.get("view") as View) || "week";
  const date = params.get("date") || localDateKey();
  const today = localDateKey();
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
  const [selected, setSelected] = useState<PlannerItem | null>(null);
  const [listDate, setListDate] = useState<string | null>(null);
  const dialogOpener = useRef<HTMLButtonElement>(null);
  const addEventButton = useRef<HTMLButtonElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const dateList = useRef<HTMLDivElement>(null);
  const returnRowKey = useRef<string>(null);
  const dialogMode = eventOpen ? "edit" : selected ? "details" : listDate ? "list" : "closed";

  useLayoutEffect(() => {
    if (dialogMode === "closed") return;
    const row = dialogMode === "list" && returnRowKey.current
      ? Array.from(dateList.current?.querySelectorAll<HTMLButtonElement>("[data-item-key]") ?? [])
        .find((button) => button.dataset.itemKey === returnRowKey.current)
      : undefined;
    (row ?? dialogTitle.current)?.focus();
  }, [dialogMode]);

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
  const eventBusy = createEvent.isPending || updateEvent.isPending || archiveEvent.isPending;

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

  const groupsByDate = useMemo(() => new Map(
    Array.from(itemsByDate, ([day, items]) => [day, plannerDayGroups(items)]),
  ), [itemsByDate]);

  const listGroups = listDate ? groupsByDate.get(listDate) : undefined;

  const hours = useMemo(() => {
    const items = (data?.items ?? []).filter(isTimed);
    let startHour = 6;
    let endHour = 22;
    for (const item of items) {
      startHour = Math.min(startHour, Math.floor(item.startMinute / 60));
      endHour = Math.max(endHour, Math.ceil(item.endMinute / 60));
    }
    startHour = Math.max(0, startHour);
    endHour = Math.min(24, Math.max(startHour + 1, endHour));
    return { startHour, endHour, totalMinutes: (endHour - startHour) * 60 };
  }, [data?.items]);

  function layoutFor(items: PlannerItem[]) {
    const timed = items.filter(isTimed).sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);
    const laneEnds: number[] = [];
    const laneOf = new Map<string, number>();
    for (const item of timed) {
      let lane = laneEnds.findIndex((end) => end <= item.startMinute);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.endMinute);
      } else {
        laneEnds[lane] = item.endMinute;
      }
      laneOf.set(item.key, lane);
    }
    return { laneOf, laneCount: Math.max(1, laneEnds.length) };
  }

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
  function openCreateEvent(opener: HTMLButtonElement) {
    dialogOpener.current = opener;
    resetEventForm(date);
    setEventOpen(true);
  }
  function openEditEvent(item: PlannerItem & { kind: "event" }) {
    setSelected(null);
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

    try {
      if (editingEventId) await updateEvent.mutateAsync({ eventId: editingEventId, ...payload });
      else await createEvent.mutateAsync(payload);
    } catch {
      // Existing mutation feedback remains visible; keep the user's event form open.
      return;
    }
    closeEventForm();
  }

  async function deleteEvent() {
    if (!editingEventId) return;
    if (!window.confirm("Delete this event? This removes it from the planner.")) return;
    try { await archiveEvent.mutateAsync(editingEventId); } catch { return; }
    closeEventForm();
  }

  function closeEventForm() {
    resetEventForm(date);
    setEventOpen(false);
  }

  function openDetails(item: PlannerItem, opener: HTMLButtonElement) {
    if (listDate) returnRowKey.current = item.key;
    else dialogOpener.current = opener;
    setSelected(item);
  }

  function openDateList(day: string, opener: HTMLButtonElement) {
    returnRowKey.current = null;
    dialogOpener.current = opener;
    setListDate(day);
  }

  function closeDialog() {
    if (eventOpen) { if (!eventBusy) closeEventForm(); }
    else if (selected) setSelected(null);
    else setListDate(null);
  }

  async function rescheduleTask(taskId: string, fallbackDate = date) {
    const next = window.prompt("Reschedule to (YYYY-MM-DD):", fallbackDate);
    if (!next) return;
    try { await updateTask.mutateAsync({ taskId, scheduledOn: next }); } catch { return; }
    setSelected(null);
  }

  async function toggleTask(item: PlannerItem & { kind: "task" }) {
    try {
      await updateTask.mutateAsync({ taskId: item.taskId, action: item.status === "completed" ? "reopen" : "complete" });
    } catch { return; }
    setSelected(null);
  }

  function itemTone(item: PlannerItem): string | undefined {
    if (item.kind === "event") return planner.eventTone;
    if (item.kind === "task" && item.status === "completed") return planner.doneTone;
    if (item.kind === "task" && item.date < today && item.status !== "completed") return planner.overdueTone;
    if (item.kind === "habit" && item.status === 1) return planner.doneTone;
    if (item.kind === "habit") return planner.habitTone;
    return planner.taskTone;
  }

  function renderTimedButton(item: PlannerItem & { startMinute: number; endMinute: number }, lane: number, laneCount: number) {
    const duration = Math.max(item.endMinute - item.startMinute, 15);
    const top = ((item.startMinute - hours.startHour * 60) / hours.totalMinutes) * 100;
    const height = (duration / hours.totalMinutes) * 100;
    const width = 100 / laneCount;
    return (
      <button
        key={item.key}
        type="button"
        title={item.title}
        onClick={(event) => openDetails(item, event.currentTarget)}
        className={cn(planner.block, itemTone(item))}
        style={{
          top: `${Math.max(0, top)}%`,
          height: `${Math.max(height, 2.5)}%`,
          left: `${lane * width}%`,
          width: `calc(${width}% - 0.2rem)`,
        }}
      >
        <span className={planner.blockTitle}>{item.title}</span>
        <span className={planner.blockMeta}>
          {fmtTime(item.startMinute)}
          {item.kind === "task" && item.status === "completed" ? " · done" : ""}
        </span>
      </button>
    );
  }

  function renderAgendaRow(item: PlannerItem, inList = false) {
    const done = (item.kind === "task" && item.status === "completed") || (item.kind === "habit" && item.status === 1);
    const overdue = item.kind === "task" && item.date < today && item.status !== "completed";
    return (
      <button key={item.key} data-item-key={item.key} type="button" title={item.title} onClick={(event) => openDetails(item, event.currentTarget)} className={cn(planner.agendaRow, inList && planner.listRow)}>
        <span className={planner.agendaTime}>{inList ? itemTimeLabel(item) : isAllDay(item) ? "All day" : fmtTime(item.startMinute!)}</span>
        <span
          aria-hidden="true"
          className={cn(
            planner.chipDot,
            item.kind === "event" && planner.chipDotEvent,
            done && planner.chipDotDone,
            overdue && planner.chipDotOverdue
          )}
        />
        <span className={cn(planner.agendaTitle, done && "text-muted-foreground line-through")}>{item.title}</span>
      </button>
    );
  }

  function renderAllDayChip(item: PlannerItem) {
    const done = (item.kind === "task" && item.status === "completed") || (item.kind === "habit" && item.status === 1);
    const partial = item.kind === "habit" && item.status === 0.5;
    return (
      <button
        key={item.key}
        type="button"
        onClick={(event) => openDetails(item, event.currentTarget)}
        className={cn(planner.chip, done && planner.chipDone, partial && planner.chipPartial)}
        title={item.title}
      >
        <span className={cn(planner.chipDot, item.kind === "event" && planner.chipDotEvent, done && planner.chipDotDone)} aria-hidden="true" />
        <span>{item.title}</span>
      </button>
    );
  }

  function renderOverflow(day: string, total: number, hidden: number, habits: number, mobileMonth = false) {
    if (hidden <= 0) return null;
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${mobileMonth ? "Open date list for" : "Show all items for"} ${fmtLongDate(day)} · ${countLabel(total, "item")}`}
        onClick={(event) => openDateList(day, event.currentTarget)}
        className={cn(planner.overflowButton, mobileMonth && planner.mobileMonthOverflow)}
      >
        {mobileMonth ? countLabel(total, "item") : hidden === habits ? `+${countLabel(habits, "habit")}` : `+${hidden} more`}
      </button>
    );
  }

  function renderWeekGrid() {
    const gridDays = view === "day" ? [date] : days;
    // Day view uses a taller hour row (see .dayGrid --hour-height). The inline
    // column height must match the view's row height or the background hour
    // guides drift further from the axis/blocks with every hour.
    const hourHeightRem = view === "day" ? 3.5 : 3.25;
    return (
      <div className={cn(planner.gridFrame, view === "week" ? "hidden lg:block" : "block")}>
        <div className={planner.gridScroll}>
          <div className={view === "day" ? planner.dayGrid : planner.weekGrid}>
            <div className={planner.cornerCell} />
            {gridDays.map((day) => {
              const { weekday, day: dayNumber } = fmtMonthDay(day);
              return (
                <div key={day} className={cn(planner.dayHead, day === today && planner.dayHeadToday)}>
                  <span className={planner.dayHeadName}>{weekday}</span>
                  <span className={planner.dayHeadNumber}>{dayNumber}</span>
                </div>
              );
            })}

            <div className={planner.allDayLabel}>All day</div>
            {gridDays.map((day) => {
              const items = itemsByDate.get(day) ?? [];
              const groups = groupsByDate.get(day);
              const allDay = groups ? [...groups.events.filter(isAllDay), ...groups.allDayTasks] : [];
              const shown = dedupePreview(allDay).slice(0, CALENDAR_PREVIEW_LIMIT);
              const timedCount = items.filter(isTimed).length;
              return (
                <div key={day} className={planner.allDayCell}>
                  {shown.map(renderAllDayChip)}
                  {renderOverflow(day, items.length, items.length - shown.length - timedCount, groups?.habits.length ?? 0)}
                </div>
              );
            })}

            <div className={planner.timeAxis} style={{ height: `${(hours.endHour - hours.startHour) * hourHeightRem}rem` }}>
              {Array.from({ length: hours.endHour - hours.startHour }, (_, i) => hours.startHour + i).map((hour) => (
                <span key={hour} className={planner.hourLabel} style={{ top: `${((hour - hours.startHour) / (hours.endHour - hours.startHour)) * 100}%` }}>
                  {hour === 0 ? "" : fmtTime(hour * 60)}
                </span>
              ))}
            </div>
            {gridDays.map((day) => {
              const dayItems = (itemsByDate.get(day) ?? []).filter(isTimed);
              const { laneOf, laneCount } = layoutFor(dayItems);
              const isToday = day === today;
              const now = new Date();
              const nowMinutes = now.getHours() * 60 + now.getMinutes();
              return (
                <div
                  key={day}
                  className={planner.dayColumn}
                  style={{ height: `${(hours.endHour - hours.startHour) * hourHeightRem}rem` }}
                >
                  {dayItems.map((item) => renderTimedButton(item, laneOf.get(item.key) ?? 0, laneCount))}
                  {isToday && nowMinutes >= hours.startHour * 60 && nowMinutes <= hours.endHour * 60 ? (
                    <span
                      className={planner.nowLine}
                      style={{ top: `${((nowMinutes - hours.startHour * 60) / hours.totalMinutes) * 100}%` }}
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderWeekAgenda() {
    return (
      <div className={cn("lg:hidden", planner.gridFrame, "p-4")}>
        <div className={planner.agenda}>
          {days.map((day) => {
            const items = itemsByDate.get(day) ?? [];
            const groups = groupsByDate.get(day);
            const timed = items.filter((item) => !isAllDay(item));
            const allDay = groups ? [...groups.events.filter(isAllDay), ...groups.allDayTasks] : [];
            const visible = [...dedupePreview(timed), ...dedupePreview(allDay).slice(0, CALENDAR_PREVIEW_LIMIT)];
            return (
              <div key={day} className={planner.agendaDay}>
                <div className={planner.agendaHead}>
                  <span className={cn(planner.agendaDate, day === today && planner.agendaToday)}>
                    {fmtLongDate(day)}
                  </span>
                  <span className={planner.agendaCount}>{items.length} item{items.length === 1 ? "" : "s"}</span>
                </div>
                {items.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nothing scheduled.</p>
                ) : (
                  <>
                    <div className={planner.agendaList}>{visible.map((item) => renderAgendaRow(item))}</div>
                    {renderOverflow(day, items.length, items.length - visible.length, groups?.habits.length ?? 0)}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function renderMonth() {
    return (
      <div className={planner.gridFrame}>
        <div className={planner.monthHead}>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
            <div key={name} className={planner.monthHeadCell}>
              <span className="hidden sm:inline">{name}</span>
              <span className="sm:hidden">{name.slice(0, 1)}</span>
            </div>
          ))}
        </div>
        <div className={planner.monthGrid}>
          {days.map((day) => {
            const items = itemsByDate.get(day) ?? [];
            const groups = groupsByDate.get(day);
            const commitments = groups
              ? [...groups.events.filter(isAllDay), ...groups.allDayTasks, ...groups.events.filter((item) => !isAllDay(item)), ...groups.scheduledTasks]
              : [];
            const visible = dedupePreview(commitments).slice(0, CALENDAR_PREVIEW_LIMIT);
            const habits = groups?.habits.length ?? 0;
            const inMonth = day.slice(0, 7) === date.slice(0, 7);
            return (
              <div
                key={day}
                className={cn(planner.monthCell, !inMonth && planner.monthCellMuted)}
              >
                <button
                  type="button"
                  onClick={() => setParam({ view: "day", date: day })}
                  className={cn(planner.monthDate, day === today && planner.monthDateToday)}
                  aria-label={`Open ${fmtLongDate(day)}: ${commitments.length || habits ? `${countLabel(commitments.length, "commitment")}, ${countLabel(habits, "habit")}` : "nothing scheduled"}`}
                >
                  {Number(day.slice(8, 10))}
                </button>
                <div className="sm:hidden">
                  <div className="flex min-h-1.5 flex-wrap gap-0.5" aria-hidden="true">
                  {visible.map((item) => {
                    const done = (item.kind === "task" && item.status === "completed") || (item.kind === "habit" && item.status === 1);
                    return (
                      <span
                        key={item.key}
                        aria-hidden="true"
                        className={cn(planner.chipDot, item.kind === "event" && planner.chipDotEvent, done && planner.chipDotDone)}
                      />
                    );
                  })}
                  </div>
                  {renderOverflow(day, items.length, items.length, habits, true)}
                </div>
                <div className="hidden flex-col gap-0.5 sm:flex">
                  {visible.map((item) => {
                    const done = (item.kind === "task" && item.status === "completed") || (item.kind === "habit" && item.status === 1);
                    const overdue = item.kind === "task" && item.date < today && item.status !== "completed";
                    return (
                      <button key={item.key} type="button" title={item.title} onClick={(event) => openDetails(item, event.currentTarget)} className={planner.monthItem}>
                        <span className={cn(planner.chipDot, item.kind === "event" && planner.chipDotEvent, done && planner.chipDotDone, overdue && planner.chipDotOverdue)} aria-hidden="true" />
                        <span className={cn(done && "line-through")}>{item.title}</span>
                      </button>
                    );
                  })}
                  {renderOverflow(day, items.length, items.length - visible.length, habits)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("space-y-6", styles.page)}>
      <PageHeader
        eyebrow="Plan"
        title="Planner"
        description="Tasks, events, and habits on one timeline. Habit projections are read-only here."
        actions={
          <Button ref={addEventButton} onClick={(event) => openCreateEvent(event.currentTarget)}>
            <Plus className="size-4" /> Add event
          </Button>
        }
      />

      <div className={planner.toolbar}>
        <Button variant="outline" size="icon" aria-label="Previous" onClick={() => navigate(-1)}>
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="outline" onClick={() => setParam({ date: today })}>
          Today
        </Button>
        <Button variant="outline" size="icon" aria-label="Next" onClick={() => navigate(1)}>
          <ChevronRight className="size-4" />
        </Button>
        <span className={planner.toolbarLabel}>
          {view === "month"
            ? new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(`${date}T12:00:00`))
            : view === "week"
              ? fmtRange(range.from, range.to)
              : fmtLongDate(date)}
        </span>
        <div className={planner.toolbarSpacer} />
        <div className={planner.viewSwitch} role="group" aria-label="Calendar view">
          {(["month", "week", "day"] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setParam({ view: v })}
              aria-pressed={view === v}
              className={cn(view === v && planner.viewSwitchActive)}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div role="status" aria-label="Loading planner"><CalendarSkeleton /></div>
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load planner.</p>
      ) : view === "month" ? (
        renderMonth()
      ) : (
        <>
          {view === "week" ? renderWeekAgenda() : null}
          {renderWeekGrid()}
        </>
      )}

      <div className={planner.legend} aria-hidden="true">
        <span className={planner.legendItem}>
          <span className={cn(planner.legendSwatch, "bg-[var(--sage)]")} /> Task / habit
        </span>
        <span className={planner.legendItem}>
          <span className={cn(planner.legendSwatch, "bg-[var(--coral)]")} /> Event
        </span>
        <span className={planner.legendItem}>
          <span className={cn(planner.legendSwatch, "bg-[var(--color-complete)]")} /> Complete
        </span>
        <span className={planner.legendItem}>
          <span className={cn(planner.legendSwatch, "bg-[var(--color-missed)]")} /> Overdue
        </span>
        <span className={planner.legendItem}>Timed conflicts are allowed, not blocked.</span>
      </div>

      <Dialog open={dialogMode !== "closed"} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent
          className={cn("max-h-[calc(100dvh-1rem)]", dialogMode === "list" ? "flex flex-col" : "overflow-y-auto")}
          closeDisabled={eventOpen && eventBusy}
          onOpenAutoFocus={(event) => { event.preventDefault(); dialogTitle.current?.focus(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = dialogOpener.current;
            trigger?.focus();
            if (document.activeElement !== trigger) addEventButton.current?.focus();
          }}
        >
          {dialogMode === "list" && listDate ? (
            <>
              <DialogHeader className="shrink-0 pr-8">
                <DialogTitle ref={dialogTitle} tabIndex={-1}>{fmtLongDate(listDate)}</DialogTitle>
                <DialogDescription>Every item on this date. Select one to see its details.</DialogDescription>
              </DialogHeader>
              <div ref={dateList} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain">
                {listGroups ? ([
                  ["Calendar events", listGroups.events],
                  ["All-day tasks", listGroups.allDayTasks],
                  ["Scheduled tasks", listGroups.scheduledTasks],
                  ["Habits", listGroups.habits],
                ] as const).map(([label, items]) => items.length ? (
                  <section key={label}>
                    <h3 className="py-1 text-xs font-semibold text-muted-foreground">{label}</h3>
                    <ul className="divide-y divide-border/70">
                      {items.map((item) => <li key={item.key}>{renderAgendaRow(item, true)}</li>)}
                    </ul>
                  </section>
                ) : null) : <p className="text-sm text-muted-foreground">Nothing scheduled.</p>}
              </div>
            </>
          ) : selected ? (
            <>
              <DialogHeader className="pr-8">
                <DialogTitle ref={dialogTitle} tabIndex={-1}>{selected.title}</DialogTitle>
                <DialogDescription className="capitalize">
                  {selected.kind} · {itemStatus(selected)}
                </DialogDescription>
              </DialogHeader>
              <div className={planner.detailMeta}>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarIcon /> {fmtLongDate(selected.date)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Timer className="size-3.5" /> {itemTimeLabel(selected)}
                </span>
              </div>
              {selected.kind === "event" && (selected.description || selected.location) ? (
                <div className={planner.detailNotes}>
                  {selected.location ? <p className="font-medium text-foreground">{selected.location}</p> : null}
                  {selected.description ? <p>{selected.description}</p> : null}
                </div>
              ) : null}

              <DialogFooter className="flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-start">
                {selected.kind === "task" ? (
                  <>
                    <Button size="sm" onClick={() => void toggleTask(selected)}>
                      {selected.status === "completed" ? (
                        <><Circle className="size-4" /> Reopen task</>
                      ) : (
                        <><CheckCircle2 className="size-4" /> Complete</>
                      )}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void rescheduleTask(selected.taskId, selected.date)}>
                      <MoveRight className="size-4" /> Move
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/app/focus?linkedEntityType=task&linkedEntityId=${encodeURIComponent(selected.taskId)}&label=${encodeURIComponent(selected.title)}`}>
                        <Timer className="size-4" /> Focus
                      </Link>
                    </Button>
                    <Button size="sm" variant="ghost" asChild>
                      <Link href={`/app/tasks/${selected.taskId}`}>
                        <ExternalLink className="size-4" /> Open task
                      </Link>
                    </Button>
                  </>
                ) : null}
                {selected.kind === "event" ? (
                  <>
                    <Button size="sm" onClick={() => openEditEvent(selected)}>
                      <Pencil className="size-4" /> Edit event
                    </Button>
                  </>
                ) : null}
                {selected.kind === "habit" ? (
                  <>
                    <Button size="sm" asChild>
                      <Link href="/app/today">
                        <CheckCircle2 className="size-4" /> Check in on Today
                      </Link>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/app/habits">
                        <ExternalLink className="size-4" /> Manage habit
                      </Link>
                    </Button>
                  </>
                ) : null}
                {listDate ? <Button size="sm" variant="ghost" onClick={closeDialog}>Back to day list</Button> : null}
              </DialogFooter>
            </>
          ) : eventOpen ? (
            <>
          <DialogHeader className="pr-8">
            <DialogTitle ref={dialogTitle} tabIndex={-1}>{editingEventId ? "Edit event" : "New event"}</DialogTitle>
            <DialogDescription>{editingEventId ? "Update or delete this calendar event." : "Create a one-off calendar event."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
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
              <Button variant="outline" onClick={closeEventForm} disabled={eventBusy}>Cancel</Button>
              <Button onClick={() => void submitEvent()} disabled={eventBusy || !eventTitle.trim()}>
                {editingEventId ? "Save event" : "Create event"}
              </Button>
            </div>
          </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5" aria-hidden="true">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}
