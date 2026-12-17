"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Flame,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { HabitEditorDialog, useHabitEditor } from "@/components/habits/habit-editor-dialog";
import { HabitsSectionNav } from "@/components/habits/habits-section-nav";
import styles from "@/components/tracking/tracking.module.css";
import manageStyles from "./manage-habits.module.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { CATEGORY_COLORS } from "@/lib/constants";
import {
  filterManageHabits,
  groupManageHabits,
  HABIT_MANAGE_CATEGORY_LABELS,
  HABIT_MANAGE_CATEGORY_ORDER,
  parseHabitManageSort,
  parseHabitManageView,
  summarizeManageHabits,
  type HabitManageSort,
  type HabitManageView,
} from "@/domain/habit-manage";
import { streakSummary } from "@/domain/calculations";
import { scheduledDatesForRange } from "@/domain/schedule";
import { useAnalytics, useHabits, useUpdateHabit } from "@/lib/hooks/use-workspace";
import { useReadingBooks } from "@/lib/hooks/use-reading";
import type { Habit, HabitCategory } from "@/domain/types";
import { cn } from "@/lib/utils";

const SORT_STORAGE_KEY = "ethos-manage-habits-sort";
const VIEW_STORAGE_KEY = "ethos-manage-habits-view";
const SECTION_PAGE_SIZE = 6;

/** Match the <768px breakpoint; safely false in environments without matchMedia. */
function useIsMobile(): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    const mql = window.matchMedia("(max-width: 47.99rem)");
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  const getSnapshot = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 47.99rem)").matches;
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

const subscribeNoop = () => () => {};

function readStoredSort(): HabitManageSort {
  if (typeof window === "undefined") return "manual";
  try {
    return parseHabitManageSort(window.localStorage.getItem(SORT_STORAGE_KEY));
  } catch {
    return "manual";
  }
}

function readStoredView(): HabitManageView {
  if (typeof window === "undefined") return "cards";
  try {
    return parseHabitManageView(window.localStorage.getItem(VIEW_STORAGE_KEY));
  } catch {
    return "cards";
  }
}

const SORT_OPTIONS: { value: HabitManageSort; label: string }[] = [
  { value: "manual", label: "Sort: Manual order" },
  { value: "az", label: "Sort: A to Z" },
  { value: "streak", label: "Sort: Longest streak" },
  { value: "recent", label: "Sort: Recently added" },
];

interface HabitCardProps {
  habit: Habit;
  streak: number;
  linkLabel: string | null;
  layout: HabitManageView;
  selectMode: boolean;
  selected: boolean;
  menuOpen: boolean;
  onToggleSelect: (habit: Habit) => void;
  onEdit: (habit: Habit, anchor: HTMLElement) => void;
  onArchive: (habit: Habit) => void;
  onToggleMenu: (habitId: string) => void;
}

function HabitCard({
  habit,
  streak,
  linkLabel,
  layout,
  selectMode,
  selected,
  menuOpen,
  onToggleSelect,
  onEdit,
  onArchive,
  onToggleMenu,
}: HabitCardProps) {
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const showStreak = streak >= 1;
  const isList = layout === "list";

  const streakChip = showStreak ? (
    <span
      className="inline-flex items-center gap-0.5 font-bold text-[var(--label-accent)]"
      aria-label={`${streak} day streak`}
    >
      <Flame className="size-3.5" aria-hidden="true" />
      {streak}d
    </span>
  ) : null;

  return (
    <li
      data-habit-card={habit.id}
      className={cn(manageStyles.card, isList && manageStyles.listRow)}
    >
      {selectMode ? (
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(habit)}
          aria-label={`Select ${habit.name}`}
          className="mt-0.5 size-5 shrink-0"
          style={{ accentColor: "var(--label-accent)" }}
        />
      ) : null}
      <span
        className="mt-[7px] size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: CATEGORY_COLORS[habit.category] }}
        aria-hidden="true"
      />
      <div className={cn("min-w-0", isList ? "flex items-center gap-2" : "flex-1")}>
        <Link
          href={`/app/habits/${habit.id}`}
          className={cn(
            "text-[15px] leading-snug font-semibold hover:underline",
            isList ? "min-w-0 truncate" : "line-clamp-2"
          )}
        >
          {habit.name}
        </Link>
        {showStreak || linkLabel ? (
          <span
            className={cn(
              "text-xs text-muted-foreground",
              isList ? "hidden shrink-0 items-center gap-2 min-[520px]:inline-flex" : "mt-1 flex items-center gap-2"
            )}
          >
            {streakChip}
            {linkLabel ? <span>{linkLabel}</span> : null}
          </span>
        ) : null}
      </div>

      {!selectMode ? (
        <div className={manageStyles.actionsSlot} data-habit-actions={habit.id}>
          <div className={manageStyles.quickActions}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 rounded-full"
              aria-label={`Edit ${habit.name}`}
              aria-haspopup="dialog"
              onClick={(event) => onEdit(habit, event.currentTarget)}
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 rounded-full"
              aria-label={`Archive ${habit.name}`}
              title="Archive habit — history is kept"
              onClick={() => onArchive(habit)}
            >
              <Archive className="size-4" />
            </Button>
          </div>
          <Button
            ref={moreButtonRef}
            id={`habit-actions-${habit.id}`}
            type="button"
            variant="ghost"
            size="icon"
            className={cn("size-11 rounded-full", manageStyles.moreButton)}
            aria-label={`More actions for ${habit.name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => onToggleMenu(habit.id)}
          >
            <MoreHorizontal className="size-5" />
          </Button>
          {menuOpen ? (
            <div
              role="menu"
              aria-label={`More actions for ${habit.name}`}
              className="absolute top-full right-0 z-30 mt-1 w-48 rounded-xl border border-border bg-popover p-1 shadow-lg"
            >
              <button
                type="button"
                role="menuitem"
                className={manageStyles.menuItem}
                onClick={() => onEdit(habit, moreButtonRef.current ?? document.body)}
              >
                <Pencil className="size-4" aria-hidden="true" /> Edit
              </button>
              <button
                type="button"
                role="menuitem"
                className={manageStyles.menuItem}
                onClick={() => onArchive(habit)}
              >
                <Archive className="size-4" aria-hidden="true" /> Archive
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

interface MobileHabitRowProps {
  habit: Habit;
  streak: number;
  linkLabel: string | null;
  menuOpen: boolean;
  onEdit: (habit: Habit, anchor: HTMLElement) => void;
  onArchive: (habit: Habit) => void;
  onToggleMenu: (habitId: string) => void;
}

function MobileHabitRow({
  habit,
  streak,
  linkLabel,
  menuOpen,
  onEdit,
  onArchive,
  onToggleMenu,
}: MobileHabitRowProps) {
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <li className="relative flex min-w-0 w-full max-w-full items-center gap-3 rounded-2xl border border-border bg-card p-3">
      <span
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: CATEGORY_COLORS[habit.category] }}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <Link
          href={`/app/habits/${habit.id}`}
          className="min-w-0 text-sm leading-snug font-medium line-clamp-2 hover:underline"
        >
          {habit.name}
        </Link>
        {streak >= 1 || linkLabel ? (
          <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            {streak >= 1 ? (
              <span
                className="inline-flex items-center gap-0.5 font-bold text-[var(--label-accent)]"
                aria-label={`${streak} day streak`}
              >
                <Flame className="size-3.5" aria-hidden="true" /> {streak}d
              </span>
            ) : null}
            {linkLabel ? <span>{linkLabel}</span> : null}
          </span>
        ) : null}
      </div>
      <div
        className="relative flex size-11 shrink-0 items-center justify-center"
        data-habit-actions={habit.id}
      >
        <button
          ref={moreButtonRef}
          id={`habit-actions-${habit.id}`}
          type="button"
          aria-label={`More actions for ${habit.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => onToggleMenu(habit.id)}
          className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </button>
        {menuOpen ? (
          <div
            role="menu"
            aria-label={`More actions for ${habit.name}`}
            className="absolute top-full right-0 z-30 mt-1 w-48 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover p-1 shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              className={manageStyles.menuItem}
              onClick={() => onEdit(habit, moreButtonRef.current ?? document.body)}
            >
              <Pencil className="size-4" aria-hidden="true" /> Edit
            </button>
            <button
              type="button"
              role="menuitem"
              className={manageStyles.menuItem}
              onClick={() => onArchive(habit)}
            >
              <Archive className="size-4" aria-hidden="true" /> Archive
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export default function HabitsPage() {
  const userId = useWorkspaceUserId();
  const isMobile = useIsMobile();
  const { user, habits, isLoading, isError, refetch } = useHabits(userId);
  const analytics = useAnalytics(userId, 12);
  const booksQuery = useReadingBooks(userId);
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const updateHabit = useUpdateHabit(userId, { notify: false });
  const editor = useHabitEditor();
  const addButton = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const bulkErrorShownRef = useRef(false);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<HabitCategory | "all">("all");
  const [sort, setSort] = useState<HabitManageSort>(readStoredSort);
  const [view, setView] = useState<HabitManageView>(readStoredView);
  const [archivedMode, setArchivedMode] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedSections, setExpandedSections] = useState<Partial<Record<HabitCategory, boolean>>>({});
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const pendingFocusIdRef = useRef<string | null>(null);
  const pendingSelectFocusRef = useRef(false);
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 150);
    return () => clearTimeout(timer);
  }, [query]);

  const changeSort = (value: HabitManageSort) => {
    setSort(value);
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, value);
    } catch {
      // Ignore storage failures.
    }
  };

  const changeView = (value: HabitManageView) => {
    setView(value);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, value);
    } catch {
      // Ignore storage failures.
    }
  };

  // Streaks reuse the app's schedule-aware summary; loaded with the analytics
  // range in parallel so the habit list paints first.
  const streaks = useMemo(() => {
    const map = new Map<string, number>();
    const policy = user?.streakPolicy ?? "strict";
    const data = analytics.data;
    if (policy === "off" || !data) return map;
    const rangeStart = data.months[0] ? `${data.months[0]}-01` : `${habits[0]?.createdAt.slice(0, 10) ?? "2000-01-01"}`;
    const todayKey = format(new Date(), "yyyy-MM-dd");
    for (const habit of habits) {
      if (!habit.isActive) continue;
      const dates = scheduledDatesForRange(data.schedules, data.exceptions, rangeStart, todayKey, habit.id);
      const summary = streakSummary(
        data.logs.filter((log) => log.habitId === habit.id),
        dates,
        policy
      );
      map.set(habit.id, summary.visible ? summary.current : 0);
    }
    return map;
  }, [analytics.data, habits, user?.streakPolicy]);

  const readingLinkedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const book of booksQuery.data?.books ?? []) {
      if (book.habitId) ids.add(book.habitId);
    }
    return ids;
  }, [booksQuery.data]);

  const linkLabelFor = (habit: Habit): string | null => {
    if (readingLinkedIds.has(habit.id)) return "Linked to Reading";
    if (habit.kind === "timer") return "Linked to Focus";
    return null;
  };

  const visibleActive = useMemo(
    () => habits.filter((habit) => habit.isActive && !hiddenIds.includes(habit.id)),
    [habits, hiddenIds]
  );
  const summary = useMemo(() => summarizeManageHabits(visibleActive, streaks), [visibleActive, streaks]);

  const sections = useMemo(() => {
    const filtered = filterManageHabits(visibleActive, { query: debouncedQuery, category });
    return groupManageHabits(filtered, { sort, streaks });
  }, [visibleActive, debouncedQuery, category, sort, streaks]);

  const hasQuery = debouncedQuery.trim().length > 0;
  const visibleFlat = useMemo(
    () =>
      sections.flatMap((section) => {
        const expanded = expandedSections[section.category];
        return !hasQuery && !expanded && section.habits.length > SECTION_PAGE_SIZE
          ? section.habits.slice(0, SECTION_PAGE_SIZE)
          : section.habits;
      }),
    [sections, expandedSections, hasQuery]
  );

  const filterSourceRef = useRef("");
  useEffect(() => {
    const source = `${debouncedQuery}|${category}`;
    if (filterSourceRef.current === source) return;
    filterSourceRef.current = source;
    setAnnounce(
      visibleFlat.length === 1 ? "1 habit shown" : `${visibleFlat.length} habits shown`
    );
  }, [debouncedQuery, category, visibleFlat.length]);

  useEffect(() => {
    const id = pendingFocusIdRef.current;
    if (!id) return;
    const target = document.getElementById(`habit-actions-${id}`);
    if (target) {
      target.focus();
      pendingFocusIdRef.current = null;
    }
  }, [visibleFlat]);

  useEffect(() => {
    if (!pendingSelectFocusRef.current || selectMode) return;
    document.getElementById("manage-habits-select")?.focus();
    pendingSelectFocusRef.current = false;
  }, [selectMode]);

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(`[data-habit-actions="${openMenuId}"]`)) setOpenMenuId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenuId(null);
        document.getElementById(`habit-actions-${openMenuId}`)?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuId]);

  const handleEdit = (habit: Habit, anchor: HTMLElement) => {
    setOpenMenuId(null);
    editor.openEdit(anchor, habit);
  };

  const archiveHabit = (habit: Habit) => {
    const index = visibleFlat.findIndex((entry) => entry.id === habit.id);
    const next = visibleFlat[index + 1] ?? visibleFlat[index - 1];
    setOpenMenuId(null);
    setHiddenIds((ids) => (ids.includes(habit.id) ? ids : [...ids, habit.id]));
    if (next) pendingFocusIdRef.current = next.id;
    setAnnounce(`Archived ${habit.name}`);
    updateHabit.mutate(
      { habitId: habit.id, isActive: false },
      {
        onError: () => {
          setHiddenIds((ids) => ids.filter((id) => id !== habit.id));
          toast.error(`Could not archive “${habit.name}”.`);
          setAnnounce(`Could not archive ${habit.name}`);
        },
      }
    );
    toast.success(`Archived “${habit.name}”.`, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          setHiddenIds((ids) => ids.filter((id) => id !== habit.id));
          updateHabit.mutate({ habitId: habit.id, isActive: true });
          setAnnounce(`Restored ${habit.name}`);
          pendingFocusIdRef.current = habit.id;
        },
      },
    });
  };

  const toggleSelect = (habit: Habit) => {
    setSelectedIds((ids) =>
      ids.includes(habit.id) ? ids.filter((id) => id !== habit.id) : [...ids, habit.id]
    );
  };

  const archiveSelected = () => {
    const targets = visibleActive.filter((habit) => selectedIds.includes(habit.id));
    if (!targets.length) return;
    const targetIds = targets.map((habit) => habit.id);
    bulkErrorShownRef.current = false;
    setHiddenIds((ids) => [...ids, ...targetIds.filter((id) => !ids.includes(id))]);
    setSelectedIds([]);
    setSelectMode(false);
    pendingSelectFocusRef.current = true;
    setAnnounce(`Archived ${targets.length} habits`);
    for (const habit of targets) {
      updateHabit.mutate(
        { habitId: habit.id, isActive: false },
        {
          onError: () => {
            setHiddenIds((ids) => ids.filter((id) => id !== habit.id));
            if (!bulkErrorShownRef.current) {
              bulkErrorShownRef.current = true;
              toast.error("Some habits could not be archived.");
            }
          },
        }
      );
    }
    toast.success(`Archived ${targets.length} habits.`, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          setHiddenIds((ids) => ids.filter((id) => !targetIds.includes(id)));
          for (const habit of targets) {
            updateHabit.mutate({ habitId: habit.id, isActive: true });
          }
          setAnnounce(`Restored ${targets.length} habits`);
        },
      },
    });
  };

  const restoreHabit = (habit: Habit) => {
    updateHabit.mutate(
      { habitId: habit.id, isActive: true },
      {
        onSuccess: () => {
          toast.success(`Restored “${habit.name}”.`);
          setAnnounce(`Restored ${habit.name}`);
        },
        onError: () => {
          toast.error(`Could not restore “${habit.name}”.`);
        },
      }
    );
  };

  const clearSearch = () => {
    setQuery("");
    setDebouncedQuery("");
    searchInputRef.current?.focus();
  };

  const loading = !hydrated || isLoading;
  const archivedHabits = useMemo(() => {
    const needle = debouncedQuery.trim().toLowerCase();
    return habits.filter(
      (habit) => !habit.isActive && (!needle || habit.name.toLowerCase().includes(needle))
    );
  }, [habits, debouncedQuery]);

  const searchField = (
    <div className="relative max-w-[380px] min-w-[200px] flex-1">
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        ref={searchInputRef}
        type="search"
        aria-label="Search habits"
        placeholder={`Search ${summary.activeCount} habits`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-11 rounded-full pl-9"
      />
    </div>
  );

  return (
    <div className={cn("space-y-6", styles.page)}>
      {isMobile ? (
        <>
          <HabitsSectionNav />
          <div className="grid min-w-0 w-full max-w-full gap-4">
            {archivedMode ? (
              <div className="grid min-w-0 w-full max-w-full gap-4">
                <header className="min-w-0">
                  <h1 className="font-serif text-[1.875rem] leading-tight font-medium tracking-tight">
                    Archived habits
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Archived habits keep their history. Restore one any time.
                  </p>
                </header>
                <div className="flex min-w-0 w-full max-w-full items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setArchivedMode(false)}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-medium"
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" /> Back
                  </button>
                  <div className="relative min-w-0 flex-1">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      aria-label="Search archived habits"
                      placeholder="Search archived habits"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      className="min-h-11 w-full rounded-full pl-9 text-base"
                    />
                  </div>
                </div>
                {loading ? (
                  <div role="status" aria-label="Loading archived habits" className="grid gap-2">
                    {[0, 1, 2].map((index) => (
                      <div key={index} className="h-16 animate-pulse rounded-2xl bg-muted" />
                    ))}
                  </div>
                ) : archivedHabits.length === 0 ? (
                  <p className={styles.empty}>
                    {hasQuery ? `No archived habits match “${debouncedQuery.trim()}”.` : "No archived habits yet."}
                  </p>
                ) : (
                  <section aria-labelledby="manage-habits-mobile-archived-heading" className="space-y-3">
                    <h2
                      id="manage-habits-mobile-archived-heading"
                      className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase"
                    >
                      Archived ({archivedHabits.length})
                    </h2>
                    <ul className="min-w-0 w-full max-w-full space-y-2">
                      {archivedHabits.map((habit) => (
                        <li
                          key={habit.id}
                          className="flex min-w-0 w-full max-w-full items-center gap-3 rounded-2xl border border-border bg-card p-3"
                        >
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: CATEGORY_COLORS[habit.category] }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-muted-foreground">
                              {habit.name}
                            </span>
                            <span className="text-xs text-muted-foreground capitalize">
                              {HABIT_MANAGE_CATEGORY_LABELS[habit.category]}
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-11 shrink-0 rounded-full"
                            aria-label={`Restore ${habit.name}`}
                            onClick={() => restoreHabit(habit)}
                          >
                            <ArchiveRestore className="size-4" /> Restore
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            ) : (
              <>
                <header className="flex min-w-0 w-full max-w-full items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h1 className="font-serif text-[1.875rem] leading-tight font-medium tracking-tight">
                      Manage habits
                    </h1>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {summary.activeCount} active · {summary.onStreakCount} on a streak
                    </p>
                  </div>
                  <button
                    ref={addButton}
                    type="button"
                    aria-haspopup="dialog"
                    onClick={(event) => editor.openCreate(event.currentTarget)}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
                  >
                    <Plus className="size-4" aria-hidden="true" /> New
                  </button>
                </header>

                <div className="relative min-w-0 w-full max-w-full">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    ref={searchInputRef}
                    type="search"
                    aria-label="Search habits"
                    placeholder={`Search ${summary.activeCount} habits`}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className="min-h-11 w-full rounded-full pl-9 text-base"
                  />
                </div>

                {!loading && !isError && habits.length > 0 ? (
                  <div
                    className="flex min-w-0 w-full max-w-full gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    role="group"
                    aria-label="Filter by category"
                  >
                    <button
                      type="button"
                      aria-pressed={category === "all"}
                      onClick={() => setCategory("all")}
                      className={cn(
                        "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors",
                        category === "all"
                          ? "border-[#1C1B18] bg-[#1C1B18] text-white"
                          : "border-border bg-card text-foreground"
                      )}
                    >
                      All {summary.activeCount}
                    </button>
                    {HABIT_MANAGE_CATEGORY_ORDER.filter(
                      (entry) => (summary.perCategory[entry] ?? 0) > 0
                    ).map((entry) => (
                      <button
                        key={entry}
                        type="button"
                        aria-pressed={category === entry}
                        onClick={() => setCategory(entry)}
                        className={cn(
                          "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors",
                          category === entry
                            ? "border-[#1C1B18] bg-[#1C1B18] text-white"
                            : "border-border bg-card text-foreground"
                        )}
                      >
                        {HABIT_MANAGE_CATEGORY_LABELS[entry]} {summary.perCategory[entry] ?? 0}
                      </button>
                    ))}
                  </div>
                ) : null}

                {loading ? (
                  <div role="status" aria-label="Loading habits" className="grid gap-2">
                    {[0, 1, 2, 3].map((index) => (
                      <div key={index} className="h-16 animate-pulse rounded-2xl bg-muted" aria-hidden="true" />
                    ))}
                  </div>
                ) : isError ? (
                  <div className="flex flex-col items-start gap-3 rounded-2xl border border-destructive/40 p-4">
                    <p className="text-sm text-destructive">Could not load habits.</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 rounded-full"
                      onClick={() => void refetch()}
                    >
                      Try again
                    </Button>
                  </div>
                ) : habits.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-10 text-center">
                    <ListChecks className="size-9 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <p className="font-serif text-xl">No habits yet</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Create your first habit to start tracking.
                      </p>
                    </div>
                    <Button
                      aria-haspopup="dialog"
                      className="h-11 rounded-full"
                      onClick={(event) => editor.openCreate(event.currentTarget)}
                    >
                      <Plus className="size-4" /> New habit
                    </Button>
                  </div>
                ) : sections.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-10 text-center">
                    {hasQuery ? (
                      <>
                        <p className="text-sm">No habits match “{debouncedQuery.trim()}”</p>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 rounded-full"
                          onClick={clearSearch}
                        >
                          Clear search
                        </Button>
                      </>
                    ) : (
                      <>
                        <p className="text-sm">
                          No habits in{" "}
                          {category !== "all"
                            ? HABIT_MANAGE_CATEGORY_LABELS[category]
                            : "this category"}{" "}
                          yet.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 rounded-full"
                          onClick={() => setCategory("all")}
                        >
                          Show all habits
                        </Button>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="grid min-w-0 w-full max-w-full gap-6">
                    {sections.map((section) => {
                      const expanded = Boolean(expandedSections[section.category]);
                      const capped =
                        !hasQuery && !expanded && section.habits.length > SECTION_PAGE_SIZE;
                      const visible = capped
                        ? section.habits.slice(0, SECTION_PAGE_SIZE)
                        : section.habits;
                      return (
                        <section
                          key={section.category}
                          aria-labelledby={`manage-habits-mobile-${section.category}-heading`}
                          className="min-w-0 w-full max-w-full space-y-3"
                        >
                          <div className="flex min-w-0 w-full max-w-full items-center gap-2.5">
                            <span
                              className="size-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: CATEGORY_COLORS[section.category] }}
                              aria-hidden="true"
                            />
                            <h2
                              id={`manage-habits-mobile-${section.category}-heading`}
                              className="min-w-0 font-serif text-xl leading-tight font-medium tracking-tight"
                            >
                              {HABIT_MANAGE_CATEGORY_LABELS[section.category]}
                            </h2>
                            <span className="text-sm text-muted-foreground">
                              {section.habits.length}
                            </span>
                            {section.habits.length > SECTION_PAGE_SIZE && !hasQuery ? (
                              <button
                                type="button"
                                className="ml-auto min-h-11 shrink-0 px-2 text-sm font-medium text-[var(--label-accent)] hover:underline"
                                aria-expanded={expanded}
                                onClick={() =>
                                  setExpandedSections((current) => ({
                                    ...current,
                                    [section.category]: !expanded,
                                  }))
                                }
                              >
                                {expanded ? "Show less" : "Show all →"}
                              </button>
                            ) : null}
                          </div>
                          <ul className="min-w-0 w-full max-w-full space-y-2">
                            {visible.map((habit) => (
                              <MobileHabitRow
                                key={habit.id}
                                habit={habit}
                                streak={streaks.get(habit.id) ?? 0}
                                linkLabel={linkLabelFor(habit)}
                                menuOpen={openMenuId === habit.id}
                                onEdit={handleEdit}
                                onArchive={archiveHabit}
                                onToggleMenu={(id) =>
                                  setOpenMenuId((current) => (current === id ? null : id))
                                }
                              />
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <HabitsSectionNav />
          <PageHeader
        eyebrow="Habits"
        title={archivedMode ? "Archived habits" : "Manage habits"}
        description={
          archivedMode
            ? "Archived habits keep their history. Restore one any time."
            : `${summary.activeCount} active · ${summary.onStreakCount} on a streak. Edit, reorder or archive what you track.`
        }
        actions={
          archivedMode ? null : (
            <Button
              ref={addButton}
              aria-haspopup="dialog"
              className="h-11 rounded-full px-4"
              onClick={(event) => editor.openCreate(event.currentTarget)}
            >
              <Plus className="size-4" /> New habit
            </Button>
          )
        }
      />

      {archivedMode ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-full"
              onClick={() => setArchivedMode(false)}
            >
              <ArrowLeft className="size-4" /> Back to active habits
            </Button>
            {searchField}
          </div>
          {loading ? (
            <div role="status" aria-label="Loading archived habits">
              <div className="space-y-2">
                {[0, 1, 2].map((index) => (
                  <div key={index} className={cn("animate-pulse rounded-[14px] bg-muted", manageStyles.skeletonCard)} />
                ))}
              </div>
            </div>
          ) : archivedHabits.length === 0 ? (
            <p className={styles.empty}>
              {hasQuery ? `No archived habits match “${debouncedQuery.trim()}”.` : "No archived habits yet."}
            </p>
          ) : (
            <section aria-labelledby="manage-habits-archived-heading" className="space-y-3">
              <h2 id="manage-habits-archived-heading" className={styles.sectionLabel}>
                Archived ({archivedHabits.length})
              </h2>
              <ul className="space-y-2">
                {archivedHabits.map((habit) => (
                  <li
                    key={habit.id}
                    className={cn(manageStyles.card, manageStyles.listRow)}
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: CATEGORY_COLORS[habit.category] }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-muted-foreground">
                        {habit.name}
                      </span>
                      <span className="text-xs text-muted-foreground capitalize">
                        {HABIT_MANAGE_CATEGORY_LABELS[habit.category]}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 rounded-full"
                      aria-label={`Restore ${habit.name}`}
                      onClick={() => restoreHabit(habit)}
                    >
                      <ArchiveRestore className="size-4" /> Restore
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <>
          {!loading && !isError && habits.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {searchField}
                <select
                  aria-label="Sort habits"
                  value={sort}
                  onChange={(event) => changeSort(parseHabitManageSort(event.target.value))}
                  className="h-11 rounded-full border border-border bg-card px-3 text-sm font-medium"
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <div
                  role="group"
                  aria-label="Habit view"
                  className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted/60 p-1"
                >
                  {(["cards", "list"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={view === mode}
                      onClick={() => changeView(mode)}
                      className={cn(
                        "h-9 rounded-full px-4 text-sm font-medium capitalize transition-colors",
                        view === mode
                          ? "bg-foreground text-background shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                <button
                  id="manage-habits-select"
                  type="button"
                  aria-pressed={selectMode}
                  onClick={() => {
                    setSelectMode((active) => !active);
                    setSelectedIds([]);
                    setOpenMenuId(null);
                  }}
                  className={cn(
                    "h-11 rounded-full border px-4 text-sm font-medium transition-colors",
                    selectMode
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card hover:bg-muted"
                  )}
                >
                  Select
                </button>
                <button
                  type="button"
                  className="ml-auto h-11 px-2 text-sm font-medium text-[var(--label-accent)] hover:underline"
                  onClick={() => setArchivedMode(true)}
                >
                  Archived →
                </button>
              </div>

              <div
                className="flex gap-2 overflow-x-auto pb-1"
                role="group"
                aria-label="Filter by category"
              >
                <button
                  type="button"
                  aria-pressed={category === "all"}
                  onClick={() => setCategory("all")}
                  className={cn(
                    "h-11 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors",
                    category === "all"
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card hover:bg-muted"
                  )}
                >
                  All {summary.activeCount}
                </button>
                {HABIT_MANAGE_CATEGORY_ORDER.filter(
                  (entry) => (summary.perCategory[entry] ?? 0) > 0
                ).map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    aria-pressed={category === entry}
                    onClick={() => setCategory(entry)}
                    className={cn(
                      "h-11 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors",
                      category === entry
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card hover:bg-muted"
                    )}
                  >
                    {HABIT_MANAGE_CATEGORY_LABELS[entry]} {summary.perCategory[entry] ?? 0}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {selectMode ? (
            <div className="sticky bottom-4 z-30 flex flex-wrap items-center gap-2 rounded-full border border-border bg-card px-4 py-2 shadow-lg">
              <span className="text-sm font-medium" role="status">
                {selectedIds.length} selected
              </span>
              <Button
                type="button"
                size="sm"
                className="h-11 rounded-full"
                disabled={selectedIds.length === 0}
                onClick={archiveSelected}
              >
                <Archive className="size-4" /> Archive
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11 rounded-full"
                onClick={() => {
                  setSelectMode(false);
                  setSelectedIds([]);
                }}
              >
                Cancel
              </Button>
            </div>
          ) : null}

          {loading ? (
            <div role="status" aria-label="Loading habits" className="space-y-6">
              {[0, 1].map((sectionIndex) => (
                <div key={sectionIndex} className="space-y-3">
                  <div className="h-6 w-32 animate-pulse rounded bg-muted" aria-hidden="true" />
                  <div className={manageStyles.sectionGrid} aria-hidden="true">
                    {[0, 1, 2].map((cardIndex) => (
                      <div
                        key={cardIndex}
                        className={cn("animate-pulse bg-muted", manageStyles.skeletonCard)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-destructive/40 px-4 py-5">
              <p className="text-sm text-destructive">Could not load habits.</p>
              <Button type="button" variant="outline" size="sm" className="h-11 rounded-full" onClick={() => void refetch()}>
                Try again
              </Button>
            </div>
          ) : habits.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center">
              <ListChecks className="size-9 text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="font-serif text-xl">No habits yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Create your first habit to start tracking.
                </p>
              </div>
              <Button
                aria-haspopup="dialog"
                className="h-11 rounded-full"
                onClick={(event) => editor.openCreate(event.currentTarget)}
              >
                <Plus className="size-4" /> New habit
              </Button>
            </div>
          ) : sections.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center">
              {hasQuery ? (
                <>
                  <p className="text-sm">
                    No habits match “{debouncedQuery.trim()}”
                  </p>
                  <Button type="button" variant="outline" className="h-11 rounded-full" onClick={clearSearch}>
                    Clear search
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm">
                    No habits in {category !== "all" ? HABIT_MANAGE_CATEGORY_LABELS[category] : "this category"} yet.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-full"
                    onClick={() => setCategory("all")}
                  >
                    Show all habits
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-10">
              {sections.map((section) => {
                const expanded = Boolean(expandedSections[section.category]);
                const capped =
                  !hasQuery && !expanded && section.habits.length > SECTION_PAGE_SIZE;
                const visible = capped ? section.habits.slice(0, SECTION_PAGE_SIZE) : section.habits;
                return (
                  <section
                    key={section.category}
                    aria-labelledby={`manage-habits-${section.category}-heading`}
                    className="space-y-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLORS[section.category] }}
                        aria-hidden="true"
                      />
                      <h2
                        id={`manage-habits-${section.category}-heading`}
                        className="font-serif text-[22px] leading-tight font-medium tracking-tight"
                      >
                        {HABIT_MANAGE_CATEGORY_LABELS[section.category]}
                      </h2>
                      <span className="text-sm text-muted-foreground">{section.habits.length}</span>
                      {section.habits.length > SECTION_PAGE_SIZE && !hasQuery ? (
                        <button
                          type="button"
                          className="ml-auto h-11 px-2 text-sm font-medium text-[var(--label-accent)] hover:underline"
                          aria-expanded={expanded}
                          onClick={() =>
                            setExpandedSections((current) => ({
                              ...current,
                              [section.category]: !expanded,
                            }))
                          }
                        >
                          {expanded ? "Show fewer" : `Show all ${section.habits.length} →`}
                        </button>
                      ) : null}
                    </div>
                    <ul
                      className={cn(
                        view === "cards" ? manageStyles.sectionGrid : "space-y-2"
                      )}
                    >
                      {visible.map((habit) => (
                        <HabitCard
                          key={habit.id}
                          habit={habit}
                          streak={streaks.get(habit.id) ?? 0}
                          linkLabel={linkLabelFor(habit)}
                          layout={view}
                          selectMode={selectMode}
                          selected={selectedIds.includes(habit.id)}
                          menuOpen={openMenuId === habit.id}
                          onToggleSelect={toggleSelect}
                          onEdit={handleEdit}
                          onArchive={archiveHabit}
                          onToggleMenu={(id) => setOpenMenuId((current) => (current === id ? null : id))}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
        </>
      )}

      <p className={styles.privacyNote}>
        <ShieldCheck className="size-4" aria-hidden="true" />
        <span>
          <strong>Private by default.</strong> Your habits and their history belong to your
          account. Sharing only happens through an invite-only Circle you create.
        </span>
      </p>

      <div aria-live="polite" className="sr-only">
        {announce}
      </div>

      <HabitEditorDialog {...editor.dialogProps} nextOrder={habits.length} fallbackFocus={addButton} />
    </div>
  );
}
