"use client";

import { Button } from "@/components/ui/button";

export default function TasksError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-6">
      <h2 className="text-base font-semibold">Could not load tasks</h2>
      <p className="text-sm text-muted-foreground">Something went wrong while loading your tasks.</p>
      <Button variant="outline" onClick={reset}>Try again</Button>
    </div>
  );
}
