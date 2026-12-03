"use client";

import Link from "next/link";
import { Sparkles } from "lucide-react";
import { DailyReflection } from "@/components/reflection/daily-reflection";
import DashboardNewConcept from "@/components/dashboard/dashboard-new-concept";
import { HabitModulePreview } from "@/components/preview/habit-module-preview";

export default function DashboardPreviewPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <span className="text-[var(--label-accent)] text-xs font-bold tracking-[0.16em] uppercase">
          Preview
        </span>
        <h1 className="font-[var(--font-newsreader)] text-[clamp(2rem,4vw,2.75rem)] leading-[1.05] font-medium tracking-[-0.05em]">
          Dashboard · new concept
        </h1>
        <p className="text-muted-foreground text-sm">
          First-open reflection and the redesigned dashboard. The current dashboard remains
          available at <Link className="text-primary font-semibold hover:underline" href="/app">/app</Link>.
        </p>
      </div>
      <DailyReflection />
      <DashboardNewConcept />
      <HabitModulePreview />
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Sparkles className="size-3" aria-hidden="true" />
        Preview build — dashboard figures are live workspace data; the reflection and reading hub
        are local previews saved in this browser, not your account.
      </p>
    </div>
  );
}
