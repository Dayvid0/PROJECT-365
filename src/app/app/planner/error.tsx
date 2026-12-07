"use client";
import { Button } from "@/components/ui/button";
export default function PlannerError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-6">
      <h2 className="text-base font-semibold">Could not load planner</h2>
      <p className="text-sm text-muted-foreground">Something went wrong while loading your planner.</p>
      <Button variant="outline" onClick={reset}>Try again</Button>
    </div>
  );
}
