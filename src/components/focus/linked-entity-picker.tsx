"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { localDateForInstant, scheduledOpportunitiesForRange } from "@/domain/schedule";
import { useGoals } from "@/lib/hooks/use-goals";
import { useTasks } from "@/lib/hooks/use-tasks";
import { useHabits } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

export type LinkableEntityType = "task" | "habit" | "goal";

interface Option {
  id: string;
  label: string;
  detail?: string;
}

type PickerProps = {
  value: string;
  resolvedLabel?: string;
  onChange: (id: string) => void;
};

/**
 * Searchable picker for the Focus session link: replaces the raw "Entity ID"
 * free-text field. Only the chosen type's data hook mounts, so opening Focus
 * with Link type = None costs no extra reads. Selection feeds the existing
 * async validation in the Focus page unchanged.
 */
export function LinkedEntityPicker({
  userId,
  type,
  value,
  resolvedLabel,
  onChange,
}: {
  userId: string;
  type: "none" | LinkableEntityType;
  value: string;
  resolvedLabel?: string;
  onChange: (id: string) => void;
}) {
  if (type === "none") {
    return <Input aria-label="Linked record" placeholder="Choose a link type first" disabled readOnly />;
  }
  if (type === "task") return <TaskPicker userId={userId} value={value} resolvedLabel={resolvedLabel} onChange={onChange} />;
  if (type === "habit") return <HabitPicker userId={userId} value={value} resolvedLabel={resolvedLabel} onChange={onChange} />;
  return <GoalPicker userId={userId} value={value} resolvedLabel={resolvedLabel} onChange={onChange} />;
}

function TaskPicker({ userId, ...props }: PickerProps & { userId: string }) {
  const query = useTasks(userId, { status: "all", limit: 100 });
  const options = useMemo<Option[]>(
    () =>
      (query.data?.tasks ?? [])
        .filter((task) => !task.archivedAt && task.status !== "cancelled")
        .map((task) => ({
          id: task.id,
          label: task.title,
          detail: task.dueOn ? `Due ${task.dueOn}` : task.status === "completed" ? "Completed" : undefined,
        })),
    [query.data],
  );
  return <PickerList type="task" options={options} loading={query.isPending} {...props} />;
}

function HabitPicker({ userId, ...props }: PickerProps & { userId: string }) {
  const { habits, schedules, exceptions, user, isLoading } = useHabits(userId);
  const options = useMemo<Option[]>(() => {
    // Match the Grid/Today list: habits scheduled today first (in habit
    // order), then the remaining active habits. Previously every active
    // habit appeared in raw position order, which did not match the
    // current Grid list users expect.
    const today = localDateForInstant(new Date(), user?.timezone ?? "UTC", 0);
    const scheduledToday = new Set(
      scheduledOpportunitiesForRange(schedules, exceptions, today, today).map((opportunity) => opportunity.habitId),
    );
    return habits
      .filter((habit) => habit.isActive)
      .map((habit) => ({ id: habit.id, label: habit.name, scheduledToday: scheduledToday.has(habit.id) }))
      .sort((a, b) => Number(b.scheduledToday) - Number(a.scheduledToday))
      .map(({ scheduledToday: _scheduledToday, ...option }) => option);
  }, [habits, schedules, exceptions, user?.timezone]);
  return <PickerList type="habit" options={options} loading={isLoading} {...props} />;
}

function GoalPicker({ userId, ...props }: PickerProps & { userId: string }) {
  const query = useGoals(userId);
  const options = useMemo<Option[]>(
    () =>
      (query.data?.goals ?? [])
        .filter((goal) => goal.status === "active")
        .map((goal) => ({ id: goal.id, label: goal.title })),
    [query.data],
  );
  return <PickerList type="goal" options={options} loading={query.isPending} {...props} />;
}

function PickerList({
  type,
  options,
  loading,
  value,
  resolvedLabel,
  onChange,
}: PickerProps & { type: LinkableEntityType; options: Option[]; loading: boolean }) {
  const [search, setSearch] = useState("");
  const selected = options.find((option) => option.id === value);
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const pool = needle ? options.filter((option) => option.label.toLowerCase().includes(needle)) : options;
    return pool.slice(0, 50);
  }, [options, search]);

  if (value) {
    return (
      <div className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-input px-3 py-1.5">
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{selected?.label ?? resolvedLabel ?? value}</span>
          <span className="block truncate text-xs text-muted-foreground">{value}</span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Clear linked record"
          onClick={() => onChange("")}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Input
        id="focus-linked-record"
        aria-label={`Search ${type}s by name`}
        placeholder={`Search ${type}s by name…`}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {loading ? (
        <p className="text-xs text-muted-foreground" role="status">Loading…</p>
      ) : filtered.length ? (
        <ul className="max-h-44 space-y-0.5 overflow-y-auto rounded-md border border-border bg-card p-1 shadow-sm" aria-label={`Matching ${type}s`}>
          {filtered.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm",
                  "hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-1",
                )}
                onClick={() => onChange(option.id)}
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {option.detail ? <span className="shrink-0 text-xs text-muted-foreground">{option.detail}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground" role="status">
          {search.trim() ? `No matching ${type}s.` : `No ${type}s available to link.`}
        </p>
      )}
    </div>
  );
}
