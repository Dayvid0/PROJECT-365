"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * Front-end demo contract for richer habit modules.
 *
 * This is a UI/behavior preview only: no backend, no cross-device sync, no
 * third-party integration. A future backend could persist the same shape.
 *
 * Shared concept:
 * - habitModule: links a rich activity surface to one habitId.
 * - user target: selected by the user (unit + target), never a hidden default
 *   for sensitive health metrics.
 * - activity log: dated entries with module-specific fields.
 * - completion rule: evaluates whether a dated log qualifies.
 * - single source of truth: for a given habitId + date (+ occurrence if used),
 *   qualifying activity creates/updates the same habit check-in; editing or
 *   deleting the activity recalculates that same occurrence instead of creating
 *   a duplicate. Metadata-only changes do not mark completion.
 */
export interface HabitModuleContract {
  habitId: string;
  moduleType: "movement" | "learning" | "meditation" | "hydration" | "reading";
  target: { unit: string; value: number; label: string };
  completionRule: { kind: "at_least" | "any"; value?: number; unit?: string };
  logs: Array<{
    id: string;
    date: string; // YYYY-MM-DD local date
    habitId: string;
    values: Record<string, number | string | null>;
    qualifies: boolean;
  }>;
  linkedCheckIn?: { habitId: string; date: string; status: 0 | 0.5 | 1 };
}

type DemoModuleId = "movement" | "learning" | "meditation" | "hydration";

interface DemoLog {
  id: string;
  date: string;
  summary: string;
  qualifies: boolean;
}

interface DemoModule {
  id: DemoModuleId;
  habitId: string;
  name: string;
  description: string;
  targetLabel: string;
  fields: string[];
  completionRule: string;
  initialLogs: DemoLog[];
}

const TODAY = "2026-12-03";

const DEMO_MODULES: DemoModule[] = [
  {
    id: "movement",
    habitId: "demo-movement",
    name: "Movement",
    description: "Type plus duration, distance, or reps — whichever fits the day.",
    targetLabel: "Target: 20 minutes",
    fields: ["Type", "Minutes", "Distance/reps (optional)"],
    completionRule: "At least 20 minutes logged",
    initialLogs: [{ id: "m1", date: TODAY, summary: "Walk · 20 min", qualifies: true }],
  },
  {
    id: "learning",
    habitId: "demo-learning",
    name: "Learning",
    description: "Topic or lesson plus focused minutes.",
    targetLabel: "Target: 15 focused minutes",
    fields: ["Topic/lesson", "Focused minutes"],
    completionRule: "At least 15 focused minutes",
    initialLogs: [],
  },
  {
    id: "meditation",
    habitId: "demo-meditation",
    name: "Meditation",
    description: "Minutes and an optional practice type.",
    targetLabel: "Target: 5 minutes",
    fields: ["Minutes", "Type (optional)"],
    completionRule: "At least 5 minutes logged",
    initialLogs: [],
  },
  {
    id: "hydration",
    habitId: "demo-hydration",
    name: "Hydration",
    description: "User-selected unit and target. No diagnostic language.",
    targetLabel: "Target: 8 glasses (user-selected)",
    fields: ["Amount", "Unit (glasses/ml/oz)"],
    completionRule: "At least target amount reached",
    initialLogs: [],
  },
];

function qualifies(moduleId: DemoModuleId, value: number): boolean {
  if (moduleId === "movement") return value >= 20;
  if (moduleId === "learning") return value >= 15;
  if (moduleId === "meditation") return value >= 5;
  return value >= 8;
}

function summaryFor(moduleId: DemoModuleId, value: number): string {
  if (moduleId === "movement") return `Movement · ${value} min`;
  if (moduleId === "learning") return `Learning · ${value} min`;
  if (moduleId === "meditation") return `Meditation · ${value} min`;
  return `Hydration · ${value} glasses`;
}

export function HabitModulePreview() {
  const [active, setActive] = useState<DemoModuleId>("movement");
  const [logsByModule, setLogsByModule] = useState<Record<DemoModuleId, DemoLog[]>>(() =>
    Object.fromEntries(DEMO_MODULES.map((module) => [module.id, module.initialLogs])) as Record<
      DemoModuleId,
      DemoLog[]
    >
  );
  const [value, setValue] = useState("");

  const selected = DEMO_MODULES.find((module) => module.id === active) ?? DEMO_MODULES[0]!;
  const logs = logsByModule[selected.id] ?? [];
  const todayLog = logs.find((log) => log.date === TODAY) ?? null;

  const save = () => {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const nextLog: DemoLog = {
      id: todayLog?.id ?? `${selected.id}-${TODAY}`,
      date: TODAY,
      summary: summaryFor(selected.id, amount),
      qualifies: qualifies(selected.id, amount),
    };
    setLogsByModule((current) => {
      const existing = current[selected.id];
      const hasToday = existing.some((log) => log.date === TODAY);
      return {
        ...current,
        [selected.id]: hasToday
          ? existing.map((log) => (log.date === TODAY ? nextLog : log))
          : [nextLog, ...existing],
      };
    });
    setValue("");
  };

  const removeToday = () => {
    setLogsByModule((current) => ({
      ...current,
      [selected.id]: current[selected.id].filter((log) => log.date !== TODAY),
    }));
  };

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle>Reusable habit-module preview</CardTitle>
        <CardDescription>
          Front-end demo only. Each module links to a stable <code>habitId</code> and uses one
          dated check-in: qualifying activity updates the same occurrence; editing/removing
          recalculates it. No backend sync is claimed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Habit module examples">
          {DEMO_MODULES.map((module) => (
            <Button
              key={module.id}
              size="sm"
              variant={module.id === selected.id ? "default" : "outline"}
              role="tab"
              aria-selected={module.id === selected.id}
              onClick={() => setActive(module.id)}
            >
              {module.name}
            </Button>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{selected.name}</p>
                <p className="text-xs text-muted-foreground">{selected.description}</p>
              </div>
              <Badge variant="outline" className="text-[10px]">
                {todayLog?.qualifies ? "Linked check-in: complete" : "Linked check-in: not complete"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">{selected.targetLabel}</p>
            <p className="text-xs text-muted-foreground">
              Fields: {selected.fields.join(" · ")}
            </p>
            <p className="text-xs text-muted-foreground">Rule: {selected.completionRule}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="w-32"
                type="number"
                min={1}
                inputMode="numeric"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                aria-label={`${selected.name} value`}
                placeholder="Value"
              />
              <Button size="sm" onClick={save}>Log/update today</Button>
              <Button size="sm" variant="outline" onClick={removeToday} disabled={!todayLog}>
                Remove today
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Demo behavior: same habitId + date updates one check-in. Deleting recalculates it.
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-border p-4">
            <p className="text-sm font-medium">Dated activity log</p>
            {logs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No demo logs yet.</p>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">{log.date} · {log.summary}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {log.qualifies ? "Qualifies" : "Not enough"}
                  </Badge>
                </div>
              ))
            )}
            <div className="pt-2 text-[11px] text-muted-foreground">
              <p><strong>Contract notes:</strong> health logs optional/neutral; no weight/calorie defaults, no diagnostic/shaming copy, no streak-loss warnings.</p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
