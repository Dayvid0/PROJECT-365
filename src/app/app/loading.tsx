import { EthosMark } from "@/components/brand/ethos-mark";
import { PageSkeleton } from "@/components/ui/page-skeletons";

export default function AppLoading() {
  return (
    <div role="status" aria-label="Loading ETHOS" className="space-y-6">
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <EthosMark className="size-16" />
        <p className="font-serif text-2xl font-medium tracking-tight">ETHOS</p>
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
          Opening your workspace — today&apos;s habits, tasks, streaks and focus,
          all in one place.
        </p>
        <p className="text-xs font-semibold tracking-[0.14em] text-[var(--label-accent)] uppercase">
          Build a life with intention
        </p>
      </div>
      <PageSkeleton />
    </div>
  );
}
