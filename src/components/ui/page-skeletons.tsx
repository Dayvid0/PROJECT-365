import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Shared loader states (owner, 2026-12-12): shaped skeletons that mirror
 * each page's final layout instead of one generic gray block, so content
 * arrives without layout jump. Decorative blocks are aria-hidden; callers
 * wrap them in a status region (role="status" / aria-busy).
 */

export function CardSkeleton({ className }: { className?: string }) {
  return <Skeleton aria-hidden="true" className={cn("rounded-lg", className)} />;
}

export function HeaderSkeleton({ actions = true }: { actions?: boolean }) {
  return (
    <div aria-hidden="true" className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      {actions ? <Skeleton className="h-10 w-32 rounded-lg" /> : null}
    </div>
  );
}

export function RowsSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("space-y-2", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border border-border px-3 py-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-8 w-16 shrink-0 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function StatsTilesSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("flex h-44 items-end gap-2 rounded-lg border border-border p-4", className)}>
      {[38, 62, 30, 78, 52, 92, 44].map((h, i) => (
        <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

/** Month grid: habit label column + day cells, like HabitGridTable. */
export function GridTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="space-y-1.5">
      <div className="flex gap-1.5">
        <Skeleton className="h-6 w-[16%] shrink-0" />
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-6 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex gap-1.5">
          <Skeleton className="h-9 w-[16%] shrink-0" />
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-9 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Planner week: 7 day columns with stacked blocks. */
export function CalendarSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-1.5">
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-6" />
        ))}
      </div>
      {Array.from({ length: 5 }, (_, row) => (
        <div key={row} className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Generic route fallback for loading.tsx files and page-level pending states. */
export function PageSkeleton({ variant = "cards" }: { variant?: "cards" | "rows" | "grid" | "calendar" }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-6">
      <HeaderSkeleton />
      {variant === "grid" ? (
        <GridTableSkeleton />
      ) : variant === "calendar" ? (
        <CalendarSkeleton />
      ) : variant === "rows" ? (
        <RowsSkeleton rows={6} />
      ) : (
        <>
          <StatsTilesSkeleton count={4} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-56 rounded-lg" aria-hidden="true" />
            <Skeleton className="h-56 rounded-lg" aria-hidden="true" />
          </div>
        </>
      )}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
