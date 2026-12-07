"use client";

import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "@/components/tracking/tracking.module.css";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Habit, HabitCategory } from "@/domain/types";
import { HABIT_CATEGORIES, PRESET_HABIT_COLORS } from "@/lib/constants";
import { useCreateHabit, useUpdateHabit } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

type HabitEditorRequest = { category: HabitCategory } | { habit: Habit };

export function useHabitEditor() {
  const [request, setRequest] = useState<HabitEditorRequest | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  function open(next: HabitEditorRequest, trigger: HTMLElement) {
    opener.current = trigger;
    setRequest(next);
  }

  return {
    openCreate: (trigger: HTMLElement, category: HabitCategory = "health") => open({ category }, trigger),
    openEdit: (trigger: HTMLElement, habit: Habit) => open({ habit }, trigger),
    dialogProps: { request, opener, onClose: () => setRequest(null) },
  };
}

export function HabitEditorDialog({
  request,
  opener,
  onClose,
  nextOrder,
  fallbackFocus,
}: {
  request: HabitEditorRequest | null;
  opener: RefObject<HTMLElement | null>;
  onClose: () => void;
  nextOrder: number;
  fallbackFocus: RefObject<HTMLElement | null>;
}) {
  const userId = useWorkspaceUserId();
  const createHabit = useCreateHabit(userId);
  const updateHabit = useUpdateHabit(userId);
  const created = useRef(false);
  const editing = request !== null && "habit" in request;

  async function save(form: HabitFields) {
    if (!request) return;
    const fields = { ...form, name: form.name.trim(), description: form.description.trim() || null };
    try {
      if ("habit" in request) {
        await updateHabit.mutateAsync({ ...fields, habitId: request.habit.id });
      } else {
        await createHabit.mutateAsync({ ...fields, order: nextOrder, isActive: true, kind: "check_in" });
        created.current = true;
      }
      onClose();
    } catch {
      // Error toasts are handled by the mutation hooks.
    }
  }

  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A successful create can remove an empty-state trigger on refresh.
          const trigger = opener.current;
          (created.current || !trigger?.isConnected ? fallbackFocus.current : trigger)?.focus();
          created.current = false;
        }}
      >
        <DialogHeader>
          <DialogTitle>{editing ? "Edit habit" : "New habit"}</DialogTitle>
          <DialogDescription>Name, category, and colour can all change later.</DialogDescription>
        </DialogHeader>
        {request ? (
          <HabitEditorForm
            request={request}
            pending={createHabit.isPending || updateHabit.isPending}
            onSave={save}
            onCancel={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface HabitFields {
  name: string;
  description: string;
  category: HabitCategory;
  color: string;
}

function HabitEditorForm({
  request,
  pending,
  onSave,
  onCancel,
}: {
  request: HabitEditorRequest;
  pending: boolean;
  onSave: (form: HabitFields) => Promise<void>;
  onCancel: () => void;
}) {
  const habit = "habit" in request ? request.habit : null;
  const [form, setForm] = useState<HabitFields>(() => ({
    name: habit?.name ?? "",
    description: habit?.description ?? "",
    category: "habit" in request ? request.habit.category : request.category,
    color: habit?.color ?? PRESET_HABIT_COLORS[0],
  }));
  const id = useId();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (form.name.trim()) void onSave(form);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input
          id={`${id}-name`}
          required
          maxLength={120}
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          placeholder="e.g. Read 30 minutes"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-cue`}>Cue or context</Label>
        <Input
          id={`${id}-cue`}
          maxLength={120}
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
          placeholder="e.g. After lunch · at your desk"
        />
        <p className={styles.helperText}>
          A stable cue makes the action easier to start. This is private and never shared.
        </p>
      </div>
      <div className="space-y-2">
        <span className="text-sm font-medium">Category</span>
        <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
          {HABIT_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={form.category === category}
              onClick={() => setForm({ ...form, category })}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium capitalize focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                form.category === category
                  ? "border-(--selected-border) bg-(--selected-surface) text-(--selected-foreground)"
                  : "border-border text-muted-foreground"
              )}
            >
              {category}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <span className="text-sm font-medium">Colour</span>
        <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
          {PRESET_HABIT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Choose ${color}`}
              aria-pressed={form.color === color}
              onClick={() => setForm({ ...form, color })}
              className={cn(
                "size-7 rounded-full border-2 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                form.color === color ? "border-foreground" : "border-transparent"
              )}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={pending}>{habit ? "Save" : "Create"}</Button>
      </DialogFooter>
    </form>
  );
}
