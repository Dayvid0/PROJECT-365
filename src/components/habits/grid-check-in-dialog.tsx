"use client";

import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { statusFromValue } from "@/domain/calculations";
import { scheduledOpportunitiesForRange, scheduleVersionForDate } from "@/domain/schedule";
import type { Habit, HabitLog, HabitLogEdit, HabitSchedule, HabitStatus, ScheduleException } from "@/domain/types";
import { useExternalClock } from "@/lib/hooks/use-external-clock";
import { useLocalTimer, type TimerState } from "@/lib/hooks/use-local-timer";
import { useCreateException, useDeleteException, useDeleteLog, useOnlineStatus, useUpsertLogs } from "@/lib/hooks/use-workspace";
import { usePendingCheckIns } from "@/stores/workspace-ui-store";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { CHECK_IN_STATUS_LABEL, gridDayStatus } from "./grid-check-in";

type CheckInFields = Omit<HabitLogEdit, "habitId" | "date" | "occurrence" | "updatedAt">;
type Selection = { habit: Habit; date: string };

export function GridCheckInDialog({
  userId, today, selection, logs, schedules, exceptions, opener, fallbackFocus, onClose,
}: {
  userId: string;
  today?: string;
  selection: Selection | null;
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  opener: RefObject<HTMLButtonElement | null>;
  fallbackFocus: RefObject<HTMLHeadingElement | null>;
  onClose: () => void;
}) {
  const upsert = useUpsertLogs(userId);
  const removeLog = useDeleteLog(userId);
  const excuse = useCreateException(userId);
  const unexcuse = useDeleteException(userId);
  const online = useOnlineStatus();
  const pending = usePendingCheckIns(userId);
  const busy = upsert.isPending || removeLog.isPending || excuse.isPending || unexcuse.isPending;
  const { habit, date } = selection ?? {};

  return (
    <Dialog open={Boolean(selection)} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        closeDisabled={busy}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (opener.current?.isConnected ? opener.current : fallbackFocus.current)?.focus();
        }}
      >
        {habit && date ? (
          <GridDayEditor
            key={`${habit.id}:${date}`}
            habit={habit}
            date={date}
            today={today}
            logs={logs.filter((log) => log.habitId === habit.id && log.date === date)}
            schedules={schedules.filter((schedule) => schedule.habitId === habit.id)}
            exceptions={exceptions.filter((entry) => entry.habitId === habit.id && entry.startDate <= date && date <= entry.endDate)}
            busy={busy}
            online={online}
            syncing={pending.some(({ log }) => log.habitId === habit.id && log.date === date)}
            onSave={(occurrence, fields, previous) => {
              if (today && date > today) {
                toast.error("You can't check in a future date yet.");
                return false;
              }
              const edit = { habitId: habit.id, date, occurrence, updatedAt: new Date().toISOString(), baseVersion: previous?.version, ...fields };
              const log = { status: 0 as const, ...previous, ...edit };
              if (fields.status === 1) {
                celebrateCompletion({ emoji: "🔥", label: `${habit.name} complete` });
              }
              // QA D10: close immediately and let the optimistic mutation settle in the background.
              upsert.mutate({ month: date.slice(0, 7), updates: [{ edit, log }] });
              return true;
            }}
            onRemove={(occurrence) => removeLog.mutateAsync({ month: date.slice(0, 7), habitId: habit.id, date, occurrence })}
            onExcuse={() => excuse.mutateAsync({ habitId: habit.id, startDate: date, endDate: date, kind: "skip", clearBareMisses: true })}
            onUnexcuse={(id) => unexcuse.mutateAsync({ id, date })}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function GridDayEditor({
  habit, date, today, logs, schedules, exceptions, busy, online, syncing, onSave, onRemove, onExcuse, onUnexcuse, onClose,
}: Selection & {
  today?: string;
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  busy: boolean;
  online: boolean;
  syncing: boolean;
  onSave: (occurrence: number, fields: CheckInFields, previous: HabitLog | undefined) => boolean;
  onRemove: (occurrence: number) => Promise<unknown>;
  onExcuse: () => Promise<unknown>;
  onUnexcuse: (id: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const id = useId();
  const [selected, setSelected] = useState<number>();
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const scheduled = scheduledOpportunitiesForRange(schedules, [], date, date).map(({ occurrence }) => occurrence);
  const logByOccurrence = new Map(logs.map((log) => [log.occurrence ?? 1, log]));
  const available = [...new Set([...scheduled, ...logByOccurrence.keys()])].sort((a, b) => a - b);
  const occurrence = selected !== undefined && available.includes(selected) ? selected : available[0] ?? 1;
  const log = logByOccurrence.get(occurrence);
  const draft = drafts[occurrence] ?? {};
  const exception = exceptions[0];
  const oneDaySkip = exceptions.find((item) => item.kind === "skip" && item.startDate === date && item.endDate === date);
  const status = gridDayStatus(scheduled, logs);
  const completed = scheduled.filter((number) => logByOccurrence.get(number)?.status === 1).length;
  const future = Boolean(today && date > today);
  const canChangeDay = !future && online && !syncing && !busy;
  const schedule = scheduleVersionForDate(schedules, date);
  // An older day uses the goal from its own schedule, not today's updated goal.
  const tracking = {
    ...habit,
    targetValue: schedule?.targetValue ?? habit.targetValue,
    targetDurationSeconds: schedule?.targetDurationSeconds ?? habit.targetDurationSeconds,
    unit: schedule?.unit ?? habit.unit,
  };

  function updateDraft(changes: Draft) {
    setDrafts((previous) => ({ ...previous, [occurrence]: { ...previous[occurrence], ...changes } }));
  }

  function clearDraft() {
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[occurrence];
      return next;
    });
  }

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      return true;
    } catch {
      // The mutation explains the rejection; keep the draft so it can be retried.
      return false;
    }
  }

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle className="text-xl">{habit.name}</DialogTitle>
        <DialogDescription>
          {new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { dateStyle: "full", timeZone: "UTC" })}
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm font-semibold" role="status">
        {exception ? "Excused — not counted" : status === undefined ? "No log" : CHECK_IN_STATUS_LABEL[status]}
        {!exception && scheduled.length > 1 ? ` · ${completed} of ${scheduled.length} complete` : ""}
      </p>
      {exception ? (
        <div className="space-y-3 border-t border-border pt-3">
          <p className="text-sm text-muted-foreground">
            {exception.kind === "planned_break" ? "Planned break. " : ""}
            {oneDaySkip ? "This day is excluded from scores. Removing the excuse puts it back on the schedule."
              : "This day is part of a schedule break and is excluded from scores."}
          </p>
          {oneDaySkip ? (
            <Button variant="outline" disabled={!canChangeDay} onClick={() => void run(() => onUnexcuse(oneDaySkip.id))}>
              Remove excuse
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {!scheduled.length && <p className="text-sm text-muted-foreground">Nothing is scheduled for this day. Optional check-ins don&apos;t count toward scheduled progress.</p>}
          {scheduled.length > 0 && !scheduled.includes(occurrence) && (
            <p className="text-sm text-muted-foreground">This saved check-in is outside the schedule for this date.</p>
          )}
          {available.length > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-occurrence`}>Check-in</Label>
              <select
                id={`${id}-occurrence`}
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                value={occurrence}
                disabled={busy}
                onChange={(event) => setSelected(Number(event.target.value))}
              >
                {available.map((number) => {
                  const saved = logByOccurrence.get(number);
                  return <option key={number} value={number}>{number} · {saved ? CHECK_IN_STATUS_LABEL[saved.status] : "No log"}</option>;
                })}
              </select>
            </div>
          )}
          <CheckInForm
            key={occurrence}
            habit={tracking}
            date={date}
            occurrence={occurrence}
            log={log}
            draft={draft}
            onDraft={updateDraft}
            busy={busy}
            canRemove={canChangeDay}
            onSave={async (fields) => {
              const started = onSave(occurrence, fields, log);
              if (started) {
                clearDraft();
                // QA D10: close immediately; the optimistic mutation settles in
                // the background and rolls back with a toast if the save fails.
                onClose();
              }
              return started;
            }}
            onRemove={async () => {
              const removed = await run(() => onRemove(occurrence));
              if (removed) clearDraft();
              return removed;
            }}
          />
          {/* Excuse is always offered when the day isn't already excused
              (owner, 2026-12-12) — previously hidden on unscheduled days. */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button variant="outline" disabled={!canChangeDay} onClick={() => void run(onExcuse)}>Excuse day</Button>
            <p className="text-xs text-muted-foreground">Skip this date without affecting your scores.</p>
          </div>
        </>
      )}
      {(!online || syncing) && <p className="text-xs text-muted-foreground">{online ? "Check-ins are waiting to sync." : "Offline: you can save check-ins on this device. Excusing or removing a day or check-in needs a connection."}</p>}
    </>
  );
}

interface Draft {
  status?: HabitStatus;
  amount?: string;
  note?: string;
}

function CheckInForm({
  habit, date, occurrence, log, draft, onDraft, busy, canRemove, onSave, onRemove,
}: Selection & {
  occurrence: number;
  log?: HabitLog;
  draft: Draft;
  onDraft: (changes: Draft) => void;
  busy: boolean;
  canRemove: boolean;
  onSave: (fields: CheckInFields) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const id = useId();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const saving = useRef(false);
  const measured = habit.kind !== "check_in";
  const timer = habit.kind === "timer";
  const amount = draft.amount ?? (log?.value == null ? "" : String(log.value));
  const value = amount.trim() === "" ? NaN : Number(amount);
  const validAmount = Number.isFinite(value) && value >= 0 && (!timer || Number.isSafeInteger(value));
  const changedAmount = draft.amount !== undefined && amount !== (log?.value == null ? "" : String(log.value));
  const status = measured
    ? changedAmount && validAmount ? statusFromValue(habit, value) : log?.status
    : draft.status ?? log?.status;
  const changedStatus = !measured && status !== log?.status;
  const note = draft.note ?? log?.note ?? "";
  const noteEdit = draft.note !== undefined && note.trim() !== (log?.note ?? "") ? { note: note.trim() || null } : {};
  const ready = (changedStatus || changedAmount || "note" in noteEdit) && status !== undefined && (!changedAmount || validAmount);

  async function save(fields: CheckInFields): Promise<boolean> {
    // Synchronous in-flight guard: React has not re-rendered `busy` yet when
    // two saves land in the same tick, so block the second one here. The timer
    // Finish path shares this guard with the form Save submit.
    if (saving.current) return false;
    saving.current = true;
    try {
      return await onSave(fields);
    } finally {
      saving.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy || saving.current) return;
    const statusEdit = changedStatus || changedAmount ? { status } : {};
    const valueEdit = changedAmount ? { value, unit: timer ? "seconds" : habit.unit ?? log?.unit ?? null } : {};
    void save({ ...statusEdit, ...valueEdit, ...noteEdit });
  }

  return (
    <>
      <form className="space-y-3" onSubmit={submit}>
        {measured ? (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-amount`}>{timer ? "Duration (seconds)" : "Amount"}</Label>
            <Input
              id={`${id}-amount`} type="number" inputMode={timer ? "numeric" : "decimal"} min={0} step={timer ? 1 : "any"}
              aria-describedby={`${id}-target`} value={amount} disabled={busy}
              onChange={(event) => onDraft({ amount: event.target.value })}
            />
            <p id={`${id}-target`} className="text-xs text-muted-foreground">
              Goal: {timer ? formatDuration(habit.targetDurationSeconds ?? 1) : [habit.targetValue ?? 1, habit.unit].filter(Boolean).join(" ")}. Enter 0 for a miss.
              {changedAmount && validAmount && status !== undefined ? ` ${CHECK_IN_STATUS_LABEL[status]}.` : ""}
            </p>
            {timer && (
              <TimerControls habitId={habit.id} date={date} occurrence={occurrence} busy={busy} finish={
                (seconds, startedAt, endedAt) => save({
                  ...noteEdit, value: seconds, status: statusFromValue(habit, seconds), unit: "seconds", source: "timer", startedAt, endedAt,
                })
              } />
            )}
            {timer && log?.value != null && <p className="text-xs text-muted-foreground">Finishing a new timer replaces the saved duration for this check-in.</p>}
          </div>
        ) : (
          <fieldset className="space-y-1.5" disabled={busy}>
            <legend className="text-sm font-medium">Status</legend>
            <div className="flex flex-wrap gap-2">
              {([1, 0.5, 0] as const).map((item) => (
                <Button key={item} type="button" variant={item === status ? "default" : "outline"}
                  aria-pressed={item === status} onClick={() => onDraft({ status: item })}>
                  {CHECK_IN_STATUS_LABEL[item]}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-note`}>Note</Label>
          <textarea
            id={`${id}-note`} maxLength={12000} rows={3} value={note} disabled={busy} placeholder="How did it go?"
            className="w-full rounded-md border border-input bg-background p-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
            onChange={(event) => onDraft({ note: event.target.value })}
          />
          {!log && status === undefined && note.trim() && (
            <p className="text-xs text-muted-foreground">{measured ? "Record a value to save a new check-in with this note." : "Choose a status to save a new check-in with this note."}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!ready || busy}>Save check-in</Button>
          {log && !confirmRemove && <Button type="button" variant="ghost" disabled={!canRemove} onClick={() => setConfirmRemove(true)}>Remove check-in</Button>}
        </div>
      </form>
      {confirmRemove && log && (
        <div className="space-y-2 rounded-md border border-border p-3" role="group" aria-label="Confirm removal">
          <p className="text-sm">Remove this check-in and its saved note and progress?</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmRemove(false)}>Keep check-in</Button>
            <Button type="button" variant="destructive" disabled={!canRemove}
              onClick={() => void onRemove().then((removed) => { if (removed) setConfirmRemove(false); })}>
              Remove saved check-in
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

function elapsed(timer: TimerState, now: number) {
  return timer.accumulatedSeconds + (timer.startedAt === null ? 0 : Math.max(0, Math.floor((now - timer.startedAt) / 1000)));
}

function TimerControls({ habitId, date, occurrence, busy, finish }: {
  habitId: string;
  date: string;
  occurrence: number;
  busy: boolean;
  finish: (seconds: number, startedAt: string, endedAt: string) => Promise<boolean>;
}) {
  const [timer, setTimer] = useLocalTimer(habitId, date, occurrence);
  const now = useExternalClock(1000);
  const seconds = elapsed(timer, now ?? 0);
  const running = timer.startedAt !== null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
      <time aria-label="Timer elapsed" dateTime={`PT${seconds}S`} className="min-w-14 text-sm font-semibold tabular-nums">{formatDuration(seconds)}</time>
      {running ? (
        <Button type="button" variant="outline" disabled={busy} onClick={() => setTimer({
          ...timer, firstStartedAt: timer.firstStartedAt ?? timer.startedAt ?? undefined,
          startedAt: null, accumulatedSeconds: elapsed(timer, Date.now()),
        })}>Pause timer</Button>
      ) : (
        <Button type="button" variant="outline" disabled={busy} onClick={() => {
          const time = Date.now();
          setTimer({ ...timer, startedAt: time, firstStartedAt: timer.firstStartedAt ?? time - timer.accumulatedSeconds * 1000 });
        }}>{timer.firstStartedAt || seconds > 0 ? "Resume timer" : "Start timer"}</Button>
      )}
      <Button type="button" variant="secondary" disabled={busy || seconds === 0} onClick={() => {
        const end = Date.now();
        const duration = elapsed(timer, end);
        const start = timer.firstStartedAt ?? end - duration * 1000;
        if (duration > 0) void finish(duration, new Date(start).toISOString(), new Date(end).toISOString()).then((saved) => {
          if (saved) setTimer({ startedAt: null, accumulatedSeconds: 0 });
        });
      }}>Finish timer</Button>
    </div>
  );
}
