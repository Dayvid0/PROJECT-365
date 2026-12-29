"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Lock, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  type JournalArchiveFilters,
  type JournalFacets,
  type JournalFeeling,
  type JournalHighlightSegment,
  type JournalInfluence,
} from "@/domain/journal";
import { buildHighlightSegments } from "@/domain/journal-utils";
import { useJournalArchive } from "@/lib/hooks/use-journal";
import { cn } from "@/lib/utils";

export type JournalDatePreset = "all" | "7d" | "30d" | "90d" | "year" | "custom";

export interface JournalFilterState {
  q: string;
  feelings: JournalFeeling[];
  tags: string[];
  influences: JournalInfluence[];
  datePreset: JournalDatePreset;
  from: string;
  to: string;
  starredOnly: boolean;
  includeLocked: boolean;
  month: string | null;
}

export const DEFAULT_JOURNAL_FILTERS: JournalFilterState = {
  q: "",
  feelings: [],
  tags: [],
  influences: [],
  datePreset: "all",
  from: "",
  to: "",
  starredOnly: false,
  includeLocked: true,
  month: null,
};

export function createDefaultJournalFilters(): JournalFilterState {
  return {
    ...DEFAULT_JOURNAL_FILTERS,
    feelings: [],
    tags: [],
    influences: [],
  };
}

const DATE_PRESETS: ReadonlyArray<{ value: Exclude<JournalDatePreset, "all">; label: string }> = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Custom" },
];

const DAY_MS = 86_400_000;
const MONTH_SHORT = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function localTodayKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function dateKeyToMs(key: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function msToDateKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function subtractDays(dateKey: string, days: number): string {
  const ms = dateKeyToMs(dateKey);
  if (!Number.isFinite(ms)) return dateKey;
  return msToDateKey(ms - days * DAY_MS);
}

function formatMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatBestMatchDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const month = MONTH_SHORT[Number(match[2]) - 1] ?? "";
  return `${month} ${Number(match[3])}`;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function resolveJournalDateRange(
  filters: Pick<JournalFilterState, "datePreset" | "from" | "to">,
  today = localTodayKey(),
): { from?: string; to?: string } {
  switch (filters.datePreset) {
    case "7d":
      return { from: subtractDays(today, 6), to: today };
    case "30d":
      return { from: subtractDays(today, 29), to: today };
    case "90d":
      return { from: subtractDays(today, 89), to: today };
    case "year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "custom": {
      const from = filters.from || undefined;
      const to = filters.to || undefined;
      if (from && to && from > to) return { from: to, to: from };
      return { from, to };
    }
    default:
      return {};
  }
}

export function toArchiveFilters(
  filters: JournalFilterState,
  overrides?: Partial<JournalArchiveFilters>,
): JournalArchiveFilters {
  const range = resolveJournalDateRange(filters);
  const result: JournalArchiveFilters = {
    includeLocked: filters.includeLocked,
  };
  const q = filters.q.trim();
  if (q) result.q = q;
  if (filters.feelings.length) result.feelings = [...filters.feelings];
  if (filters.tags.length) result.tags = [...filters.tags];
  if (filters.influences.length) result.influences = [...filters.influences];
  if (filters.month) result.month = filters.month;
  if (range.from) result.from = range.from;
  if (range.to) result.to = range.to;
  if (filters.starredOnly) result.starred = true;
  return overrides ? { ...result, ...overrides } : result;
}

function hasActiveDateFilter(filters: JournalFilterState): boolean {
  if (filters.datePreset === "all") return false;
  if (filters.datePreset === "custom") {
    return Boolean(filters.from || filters.to);
  }
  return true;
}

export function hasActiveJournalFilters(filters: JournalFilterState): boolean {
  return Boolean(
    filters.q.trim() ||
      filters.feelings.length ||
      filters.tags.length ||
      filters.influences.length ||
      filters.month ||
      hasActiveDateFilter(filters) ||
      filters.starredOnly ||
      !filters.includeLocked,
  );
}

function toggleValue<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function HighlightedSnippet({
  segments,
  fallback,
  className,
}: {
  segments?: JournalHighlightSegment[];
  fallback?: string;
  className?: string;
}) {
  if (segments && segments.length > 0) {
    return (
      <span className={className}>
        {segments.map((segment, index) =>
          segment.match ? (
            <mark
              key={`${index}-${segment.text.slice(0, 8)}`}
              className="rounded-[2px] bg-[#FBEFC0] px-0.5 text-[#1C1B18] dark:bg-[#F2C744]/30 dark:text-[#F5F1E8]"
            >
              {segment.text}
            </mark>
          ) : (
            <span key={`${index}-${segment.text.slice(0, 8)}`}>{segment.text}</span>
          ),
        )}
      </span>
    );
  }
  return <span className={className}>{fallback ?? ""}</span>;
}

function useJournalQueryDraft(
  filters: JournalFilterState,
  onChange: (next: JournalFilterState) => void,
) {
  const [value, setValue] = useState(filters.q);
  const lastEmittedRef = useRef(filters.q);
  const filtersRef = useRef(filters);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (filters.q === lastEmittedRef.current) return;
    clearTimer();
    lastEmittedRef.current = filters.q;
    setValue(filters.q);
  }, [filters.q, clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  const updateInput = useCallback(
    (next: string) => {
      setValue(next);
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        lastEmittedRef.current = next;
        onChange({ ...filtersRef.current, q: next });
      }, 250);
    },
    [clearTimer, onChange],
  );

  const flush = useCallback(() => {
    clearTimer();
    lastEmittedRef.current = value;
    onChange({ ...filtersRef.current, q: value });
  }, [clearTimer, onChange, value]);

  const clear = useCallback(() => {
    clearTimer();
    setValue("");
    lastEmittedRef.current = "";
    onChange({ ...filtersRef.current, q: "" });
  }, [clearTimer, onChange]);

  return { value, updateInput, flush, clear };
}

function FacetChip({
  label,
  count,
  selected,
  onToggle,
}: {
  label: string;
  count?: number;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={cn(
        "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        selected
          ? "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
          : "border-border bg-card text-muted-foreground hover:border-[#E2B72A] hover:text-foreground",
      )}
    >
      <span>{label}</span>
      {typeof count === "number" ? (
        <span className="text-[0.6875rem] tabular-nums opacity-70">{count}</span>
      ) : null}
    </button>
  );
}

interface FacetOption<T extends string> {
  value: T;
  count?: number;
}

function buildFacetOptions<T extends string>(
  facetItems: ReadonlyArray<{ value: T; count: number }> | undefined,
  selected: readonly T[],
): Array<FacetOption<T>> {
  const options: Array<FacetOption<T>> = (facetItems ?? []).map((item) => ({
    value: item.value,
    count: item.count,
  }));
  for (const value of selected) {
    if (!options.some((option) => option.value === value)) options.push({ value });
  }
  return options;
}

function FilterFields({
  filters,
  onChange,
  facets,
  idBase,
  queryValue,
  onQueryInput,
  onQueryFlush,
  onQueryClear,
  searchInputRef,
  autoFocusSearch,
}: {
  filters: JournalFilterState;
  onChange: (next: JournalFilterState) => void;
  facets?: JournalFacets;
  idBase: string;
  queryValue: string;
  onQueryInput: (value: string) => void;
  onQueryFlush: () => void;
  onQueryClear: () => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  autoFocusSearch?: boolean;
}) {
  const feelingOptions = useMemo(
    () =>
      buildFacetOptions<JournalFeeling>(
        facets?.feelings?.map((item) => ({ value: item.feeling, count: item.count })),
        filters.feelings,
      ),
    [facets, filters.feelings],
  );
  const tagOptions = useMemo(
    () =>
      buildFacetOptions<string>(
        facets?.tags?.map((item) => ({ value: item.tag, count: item.count })),
        filters.tags,
      ),
    [facets, filters.tags],
  );
  const influenceOptions = useMemo(
    () =>
      buildFacetOptions<JournalInfluence>(
        facets?.influences?.map((item) => ({ value: item.influence, count: item.count })),
        filters.influences,
      ),
    [facets, filters.influences],
  );

  const customRangeInvalid = Boolean(
    filters.datePreset === "custom" && filters.from && filters.to && filters.from > filters.to,
  );

  return (
    <div className="min-w-0 space-y-4">
      <div className="relative min-w-0">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={searchInputRef}
          aria-label="Search journal"
          placeholder="Search entries"
          value={queryValue}
          autoFocus={autoFocusSearch}
          onChange={(event) => onQueryInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onQueryClear();
              event.currentTarget.blur();
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              onQueryFlush();
            }
          }}
          className="min-h-11 min-w-0 pl-9 text-base sm:text-sm"
        />
      </div>

      <fieldset className="min-w-0 space-y-2">
        <legend className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Feelings
        </legend>
        <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Feeling filters">
          {feelingOptions.map((option) => (
            <FacetChip
              key={option.value}
              label={capitalize(option.value)}
              count={option.count}
              selected={filters.feelings.includes(option.value)}
              onToggle={() =>
                onChange({
                  ...filters,
                  feelings: toggleValue(filters.feelings, option.value),
                })
              }
            />
          ))}
          {feelingOptions.length === 0 ? (
            <span className="text-xs text-muted-foreground">No feelings yet.</span>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="min-w-0 space-y-2">
        <legend className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Tags
        </legend>
        <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Tag filters">
          {tagOptions.slice(0, 12).map((option) => (
            <FacetChip
              key={option.value}
              label={`#${option.value}`}
              count={option.count}
              selected={filters.tags.includes(option.value)}
              onToggle={() =>
                onChange({
                  ...filters,
                  tags: toggleValue(filters.tags, option.value),
                })
              }
            />
          ))}
          {tagOptions.length === 0 ? (
            <span className="text-xs text-muted-foreground">No tags yet.</span>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="min-w-0 space-y-2">
        <legend className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Influences
        </legend>
        <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Influence filters">
          {influenceOptions.map((option) => (
            <FacetChip
              key={option.value}
              label={capitalize(option.value)}
              count={option.count}
              selected={filters.influences.includes(option.value)}
              onToggle={() =>
                onChange({
                  ...filters,
                  influences: toggleValue(filters.influences, option.value),
                })
              }
            />
          ))}
          {influenceOptions.length === 0 ? (
            <span className="text-xs text-muted-foreground">No influences yet.</span>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="min-w-0 space-y-2">
        <legend className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Date
        </legend>
        <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Date presets">
          {DATE_PRESETS.map((preset) => {
            const selected = filters.datePreset === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  const nextPreset: JournalDatePreset = selected ? "all" : preset.value;
                  onChange({
                    ...filters,
                    datePreset: nextPreset,
                    ...(nextPreset === "all" ? { from: "", to: "" } : {}),
                  });
                }}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  selected
                    ? "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
                    : "border-border bg-card text-muted-foreground hover:border-[#E2B72A] hover:text-foreground",
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {filters.datePreset === "custom" ? (
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
              <span>From</span>
              <Input
                type="date"
                aria-label="From date"
                value={filters.from}
                max={filters.to || undefined}
                onChange={(event) =>
                  onChange({ ...filters, datePreset: "custom", from: event.target.value })
                }
                className="min-h-11 min-w-0 text-base sm:text-sm"
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
              <span>To</span>
              <Input
                type="date"
                aria-label="To date"
                value={filters.to}
                min={filters.from || undefined}
                onChange={(event) =>
                  onChange({ ...filters, datePreset: "custom", to: event.target.value })
                }
                className="min-h-11 min-w-0 text-base sm:text-sm"
              />
            </label>
          </div>
        ) : null}
        {customRangeInvalid ? (
          <p role="alert" className="text-xs text-destructive">
            From date must be on or before To date.
          </p>
        ) : null}
      </fieldset>

      <div className="grid min-w-0 gap-2">
        <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-1.5">
          <label htmlFor={`${idBase}-starred`} className="text-sm font-medium">
            Starred only
          </label>
          <Switch
            id={`${idBase}-starred`}
            checked={filters.starredOnly}
            onCheckedChange={(checked) => onChange({ ...filters, starredOnly: checked })}
            aria-label="Starred only"
          />
        </div>
        <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-1.5">
          <label htmlFor={`${idBase}-locked`} className="text-sm font-medium">
            Include locked
          </label>
          <Switch
            id={`${idBase}-locked`}
            checked={filters.includeLocked}
            onCheckedChange={(checked) => onChange({ ...filters, includeLocked: checked })}
            aria-label="Include locked"
          />
        </div>
      </div>
    </div>
  );
}

function ActiveFilterChips({
  filters,
  onChange,
  onClearQuery,
}: {
  filters: JournalFilterState;
  onChange: (next: JournalFilterState) => void;
  onClearQuery: () => void;
}) {
  type Chip = { key: string; label: string; remove: () => void };
  const chips: Chip[] = [];
  const nextBase = () => ({ ...filters });

  if (filters.q.trim()) {
    chips.push({
      key: "q",
      label: `Search: “${filters.q.trim()}”`,
      remove: () => onClearQuery(),
    });
  }
  if (filters.month) {
    chips.push({
      key: "month",
      label: `Month: ${formatMonthLabel(filters.month)}`,
      remove: () => onChange({ ...nextBase(), month: null }),
    });
  }
  for (const feeling of filters.feelings) {
    chips.push({
      key: `feeling-${feeling}`,
      label: capitalize(feeling),
      remove: () =>
        onChange({ ...nextBase(), feelings: filters.feelings.filter((item) => item !== feeling) }),
    });
  }
  for (const tag of filters.tags) {
    chips.push({
      key: `tag-${tag}`,
      label: `#${tag}`,
      remove: () => onChange({ ...nextBase(), tags: filters.tags.filter((item) => item !== tag) }),
    });
  }
  for (const influence of filters.influences) {
    chips.push({
      key: `influence-${influence}`,
      label: capitalize(influence),
      remove: () =>
        onChange({
          ...nextBase(),
          influences: filters.influences.filter((item) => item !== influence),
        }),
    });
  }
  if (hasActiveDateFilter(filters)) {
    const label =
      filters.datePreset === "custom"
        ? `${filters.from || "…"} – ${filters.to || "…"}`
        : DATE_PRESETS.find((preset) => preset.value === filters.datePreset)?.label ?? "Date";
    chips.push({
      key: "date",
      label,
      remove: () => onChange({ ...nextBase(), datePreset: "all", from: "", to: "" }),
    });
  }
  if (filters.starredOnly) {
    chips.push({
      key: "starred",
      label: "Starred only",
      remove: () => onChange({ ...nextBase(), starredOnly: false }),
    });
  }
  if (!filters.includeLocked) {
    chips.push({
      key: "include-locked",
      label: "Locked hidden",
      remove: () => onChange({ ...nextBase(), includeLocked: true }),
    });
  }

  if (chips.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Active filters">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.remove}
          aria-label={`Remove ${chip.label}`}
          className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-[#E2B72A] bg-[#FBEFC0] px-2.5 text-xs font-medium text-[#1C1B18] transition-opacity hover:opacity-80 dark:border-[#F2C744] dark:bg-[#F2C744]/20 dark:text-[#F5F1E8]"
        >
          <span className="truncate">{chip.label}</span>
          <X className="size-3 shrink-0" aria-hidden="true" />
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          onClearQuery();
          onChange(createDefaultJournalFilters());
        }}
        className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-[#7A5C0E] underline underline-offset-4 dark:text-[#F2C744]"
      >
        Clear all
      </button>
    </div>
  );
}

export interface DesktopSearchFiltersCardProps {
  filters: JournalFilterState;
  onChange: (next: JournalFilterState) => void;
  facets?: JournalFacets;
  totalMatching?: number;
  draftCount?: number;
  className?: string;
}

export function DesktopSearchFiltersCard({
  filters,
  onChange,
  facets,
  totalMatching,
  draftCount,
  className,
}: DesktopSearchFiltersCardProps) {
  const idBase = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { value, updateInput, flush, clear } = useJournalQueryDraft(filters, onChange);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tagName = target.tagName;
        if (
          tagName === "INPUT" ||
          tagName === "TEXTAREA" ||
          tagName === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <section
      aria-label="Search and filters"
      className={cn(
        "min-w-0 w-full max-w-full space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-xl leading-tight font-medium tracking-tight">
          Search &amp; filters
        </h2>
        {typeof totalMatching === "number" ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {totalMatching} {totalMatching === 1 ? "entry" : "entries"}
            {typeof draftCount === "number"
              ? ` · ${draftCount} ${draftCount === 1 ? "draft" : "drafts"}`
              : null}
          </span>
        ) : null}
      </div>

      <FilterFields
        filters={filters}
        onChange={onChange}
        facets={facets}
        idBase={idBase}
        queryValue={value}
        onQueryInput={updateInput}
        onQueryFlush={flush}
        onQueryClear={clear}
        searchInputRef={searchInputRef}
      />

      <ActiveFilterChips filters={filters} onChange={onChange} onClearQuery={clear} />
    </section>
  );
}

const sheetStyle = {
  top: "auto",
  bottom: 0,
  left: 0,
  right: 0,
  width: "100%",
  maxWidth: "100%",
  maxHeight: "92dvh",
  transform: "none",
  translate: "none",
  display: "flex",
  flexDirection: "column" as const,
  gap: 0,
  padding: 0,
  borderRadius: "1.5rem 1.5rem 0 0",
  borderLeft: "none",
  borderRight: "none",
  borderBottom: "none",
  overflow: "hidden",
};

export interface MobileSearchFiltersSheetProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: JournalFilterState;
  onChange: (next: JournalFilterState) => void;
  facets?: JournalFacets;
  totalMatching?: number;
  draftCount?: number;
  onShowResults?: () => void;
}

export function MobileSearchFiltersSheet({
  userId,
  open,
  onOpenChange,
  filters,
  onChange,
  facets,
  totalMatching = 0,
  draftCount = 0,
  onShowResults,
}: MobileSearchFiltersSheetProps) {
  const idBase = useId();
  const { value, updateInput, flush, clear } = useJournalQueryDraft(filters, onChange);
  const bestMatchFilters = useMemo(
    () => toArchiveFilters(filters, { limit: 1 }),
    [filters],
  );
  const bestMatch = useJournalArchive(userId, bestMatchFilters, { enabled: open });
  const firstResult = bestMatch.data?.items?.[0];

  const bestSegments = useMemo(() => {
    if (!firstResult || firstResult.isLocked) return undefined;
    if (firstResult.highlightSegments?.length) return firstResult.highlightSegments;
    const query = filters.q.trim();
    if (!query) return undefined;
    return buildHighlightSegments(firstResult.preview || firstResult.title, query);
  }, [firstResult, filters.q]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="fixed z-50 bg-card text-sm/relaxed text-card-foreground shadow-2xl"
        style={sheetStyle}
      >
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-border" aria-hidden="true" />
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-1 pb-2">
          <div className="min-w-0">
            <DialogTitle className="font-serif text-lg font-medium">Search &amp; filters</DialogTitle>
            <DialogDescription className="sr-only">
              Search journal entries and narrow them with filters.
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4">
          <FilterFields
            filters={filters}
            onChange={onChange}
            facets={facets}
            idBase={idBase}
            queryValue={value}
            onQueryInput={updateInput}
            onQueryFlush={flush}
            onQueryClear={clear}
            autoFocusSearch
          />

          <ActiveFilterChips filters={filters} onChange={onChange} onClearQuery={clear} />

          <div className="min-w-0">
            <p className="mb-1.5 text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Best match
            </p>
            {bestMatch.isLoading && !firstResult ? (
              <Skeleton className="h-20 w-full rounded-xl" />
            ) : firstResult ? (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onShowResults?.();
                }}
                className="block w-full min-w-0 rounded-xl border border-border/70 bg-muted/30 p-3 text-left transition-colors hover:border-[#E2B72A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              >
                <span className="block text-[0.625rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                  {formatBestMatchDate(firstResult.entryDate)} · BEST MATCH
                </span>
                <span className="mt-1 block truncate text-sm font-semibold">
                  {firstResult.title}
                </span>
                {firstResult.isLocked ? (
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                    Locked until {formatUnlockDate(firstResult.unlockAt)}
                  </span>
                ) : (
                  <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">
                    <HighlightedSnippet
                      segments={bestSegments}
                      fallback={firstResult.preview}
                    />
                  </span>
                )}
              </button>
            ) : (
              <p className="rounded-xl border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                No entries match these filters yet.
              </p>
            )}
          </div>
        </div>

        <div
          className="shrink-0 border-t border-border px-4 pt-3"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <button
            type="button"
            disabled={totalMatching === 0}
            onClick={() => {
              onOpenChange(false);
              onShowResults?.();
            }}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] disabled:opacity-50"
          >
            Show {totalMatching} {totalMatching === 1 ? "entry" : "entries"}
            {draftCount > 0
              ? ` · ${draftCount} ${draftCount === 1 ? "draft" : "drafts"}`
              : ""}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function formatUnlockDate(unlockAt: string | null): string {
  if (!unlockAt) return "its unlock date";
  const date = new Date(unlockAt);
  if (Number.isNaN(date.getTime())) return unlockAt;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}
