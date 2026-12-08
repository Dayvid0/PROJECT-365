"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  ListChecks,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { HabitEditorDialog, useHabitEditor } from "@/components/habits/habit-editor-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "@/components/tracking/tracking.module.css";
import { HABIT_CATEGORIES } from "@/lib/constants";
import { useHabits, useUpdateHabit } from "@/lib/hooks/use-workspace";
import type { Habit, HabitCategory } from "@/domain/types";
import { cn } from "@/lib/utils";
import { HabitsSectionNav } from "@/components/habits/habits-section-nav";

type StatusFilter = "all" | "active" | "archived";

const subscribeNoop = () => () => {};

export default function HabitsPage() {
  const userId = useWorkspaceUserId();
  const { habits, isLoading, isError } = useHabits(userId);
  // The shell can fill the shared query cache before this page hydrates.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const updateHabit = useUpdateHabit(userId);
  const editor = useHabitEditor();
  const addButton = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [category, setCategory] = useState<HabitCategory | "all">("all");

  const matching = habits.filter((habit) => {
    const matchesQuery = habit.name.toLowerCase().includes(query.trim().toLowerCase());
    const matchesStatus =
      status === "all" || (status === "active" ? habit.isActive : !habit.isActive);
    const matchesCategory = category === "all" || habit.category === category;
    return matchesQuery && matchesStatus && matchesCategory;
  });
  const active = matching.filter((habit) => habit.isActive);
  const archived = matching.filter((habit) => !habit.isActive);

  const toggleArchived = (habit: Habit) => {
    updateHabit.mutate({ habitId: habit.id, isActive: !habit.isActive });
  };

  const renderRows = (list: Habit[], isArchived: boolean) =>
    list.map((habit) => (
      <div key={habit.id} className={cn("flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2.5", styles.row)}>
        <span className={styles.rowDot} style={{ backgroundColor: habit.color }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <Link
            href={`/app/habits/${habit.id}`}
            className={cn("block truncate text-sm font-semibold hover:underline", isArchived && "text-muted-foreground line-through")}
          >
            {habit.name}
          </Link>
          <p className={cn(styles.rowMeta, "capitalize")}>{habit.category}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Edit ${habit.name}`}
          aria-haspopup="dialog"
          onClick={(event) => editor.openEdit(event.currentTarget, habit)}
        >
          <Pencil className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={isArchived ? `Restore ${habit.name}` : `Archive ${habit.name}`}
          title={isArchived ? "Restore habit" : "Archive habit — history is kept"}
          onClick={() => toggleArchived(habit)}
        >
          {isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        </Button>
      </div>
    ));

  return (
    <div className={cn("space-y-6", styles.page)}>
      <HabitsSectionNav />
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>SHAPE YOUR ROUTINE</span>
          <h1 className={styles.title}>Habits</h1>
          <p className={styles.subtitle}>Archive keeps your history intact.</p>
        </div>
        <Button ref={addButton} aria-haspopup="dialog" onClick={(event) => editor.openCreate(event.currentTarget)}>
          <Plus className="size-4" /> Add habit
        </Button>
      </div>

      <div className="space-y-3">
        <div className={cn("flex items-center gap-2", styles.actions)}>
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search habits"
            placeholder="Search habits"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className={styles.chipRow} role="group" aria-label="Filter by status">
          {(["all", "active", "archived"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
              className={cn(styles.chip, status === value && styles.chipActive)}
            >
              {value === "all" ? "All" : value === "active" ? "Active" : "Archived"}
            </button>
          ))}
        </div>
        <div className={styles.chipRow} role="group" aria-label="Filter by category">
          <button
            type="button"
            aria-pressed={category === "all"}
            onClick={() => setCategory("all")}
            className={cn(styles.chip, category === "all" && styles.chipActive)}
          >
            Every category
          </button>
          {HABIT_CATEGORIES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
              className={cn(styles.chip, category === value && styles.chipActive, "capitalize")}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      <Card className="border-border bg-card">
        <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <BookOpen className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">Reading hub preview</p>
              <p className="text-xs text-muted-foreground">
                Explore the front-end reading concept: sessions, private notes, and a demo linked check-in rule.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link href="/app/preview/reading">Open reading hub</Link>
          </Button>
        </CardContent>
      </Card>

      {!hydrated || isLoading ? (
        <div className="h-64 animate-pulse rounded-lg bg-muted" />
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load habits. Refresh to retry.</p>
      ) : habits.length === 0 ? (
        <Card className="border-border bg-card">
          <CardHeader className="items-center text-center">
            <ListChecks className="size-10 text-muted-foreground" />
            <CardTitle>No habits yet</CardTitle>
            <CardDescription>Create one, or revisit onboarding for the starter set.</CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-2">
            <Button aria-haspopup="dialog" onClick={(event) => editor.openCreate(event.currentTarget)}>
              Create a habit
            </Button>
            <Button variant="outline" asChild>
              <a href="/onboarding">See starter set</a>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className={styles.sectionLabel}>Active ({active.length})</h2>
            {active.length ? renderRows(active, false) : <p className={styles.empty}>Nothing matches these filters yet.</p>}
          </section>
          {archived.length > 0 ? (
            <section className="space-y-2">
              <h2 className={styles.sectionLabel}>Archived ({archived.length})</h2>
              {renderRows(archived, true)}
            </section>
          ) : null}
          <p className={styles.privacyNote}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span>
              <strong>Private by default.</strong> Your habits and their history belong to your
              account. Sharing only happens through an invite-only Circle you create.
            </span>
          </p>
        </div>
      )}

      <HabitEditorDialog {...editor.dialogProps} nextOrder={habits.length} fallbackFocus={addButton} />
    </div>
  );
}
