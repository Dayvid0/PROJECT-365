"use client";

import { useEffect, useMemo, useState } from "react";
import { Pause, Play, Square, XCircle } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { elapsedFocusSeconds } from "@/domain/focus";
import { useFocus, useFocusAction, useStartFocus } from "@/lib/hooks/use-focus";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

function fmtSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${sec}s`;
}

export default function FocusPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useFocus(userId);
  const start = useStartFocus(userId);
  const action = useFocusAction(userId);
  const [now, setNow] = useState(() => new Date());
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<"focus" | "break">("focus");
  const [linkType, setLinkType] = useState<"none" | "task" | "habit" | "goal">("none");
  const [linkId, setLinkId] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const active = data?.active ?? null;
  const sessions = data?.sessions ?? [];
  const summary = data?.summary;

  const activeElapsed = useMemo(() => (active ? elapsedFocusSeconds(active, now) : 0), [active, now]);

  return (
    <div className={cn("space-y-6", styles.page)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-3", styles.pageHead)}>
        <div>
          <span className={styles.eyebrow}>FOCUS</span>
          <h1 className={styles.title}>Focus sessions</h1>
          <p className={styles.subtitle}>Track actual focus time. Sessions are separate from habit timers and do not auto-complete tasks or habits.</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-border bg-card"><CardHeader className="pb-2"><CardDescription>Today (focus)</CardDescription><CardTitle className="text-2xl">{fmtSeconds(summary?.todaySeconds ?? 0)}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">{summary?.completedToday ?? 0} completed session(s)</CardContent></Card>
        <Card className="border-border bg-card"><CardHeader className="pb-2"><CardDescription>This week (focus)</CardDescription><CardTitle className="text-2xl">{fmtSeconds(summary?.weekSeconds ?? 0)}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">{summary?.completedThisWeek ?? 0} completed session(s)</CardContent></Card>
        <Card className="border-border bg-card"><CardHeader className="pb-2"><CardDescription>Active session</CardDescription><CardTitle className="text-2xl">{active ? fmtSeconds(activeElapsed) : "None"}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">{active ? `${active.kind} · ${active.status}` : "Start a session when ready."}</CardContent></Card>
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">{active ? "Current session" : "Start a focus session"}</CardTitle>
          <CardDescription>{active ? "Pause, resume, complete, or cancel. Completing does not auto-complete linked tasks/habits." : "Only one active session at a time."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {active ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={active.status === "running" ? "default" : "secondary"}>{active.status}</Badge>
                <span className="text-sm font-medium">{active.label || (active.kind === "break" ? "Break" : "Focus session")}</span>
                {active.linkedEntityType ? <span className="text-xs text-muted-foreground">Linked: {active.linkedEntityType} {active.linkedEntityId}</span> : null}
              </div>
              <div className="text-3xl font-semibold tabular-nums">{fmtSeconds(activeElapsed)}</div>
              <div className="flex flex-wrap gap-2">
                {active.status === "running" ? <Button variant="outline" onClick={() => action.mutate({ id: active.id, action: "pause" })} disabled={action.isPending}><Pause className="size-4" /> Pause</Button> : <Button variant="outline" onClick={() => action.mutate({ id: active.id, action: "resume" })} disabled={action.isPending}><Play className="size-4" /> Resume</Button>}
                <Button onClick={() => action.mutate({ id: active.id, action: "complete", note: note.trim() || null })} disabled={action.isPending}><Square className="size-4" /> Complete</Button>
                <Button variant="ghost" onClick={() => { if (window.confirm("Cancel this session?")) action.mutate({ id: active.id, action: "cancel", note: note.trim() || null }); }} disabled={action.isPending}><XCircle className="size-4" /> Cancel</Button>
              </div>
              <div className="grid gap-1.5 max-w-xl">
                <Label htmlFor="focus-note">Session note (optional)</Label>
                <Input id="focus-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you work on?" maxLength={2000} />
              </div>
            </div>
          ) : (
            <div className="grid gap-3 max-w-xl">
              <div className="grid gap-1.5"><Label htmlFor="focus-label">Label (optional)</Label><Input id="focus-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Deep work, study..." maxLength={160} /></div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5"><Label>Type</Label>
                  <Select value={kind} onValueChange={(v) => setKind(v as "focus" | "break")}>
                    <SelectTrigger aria-label="Session type"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="focus">Focus</SelectItem><SelectItem value="break">Break</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5"><Label>Link (optional)</Label>
                  <Select value={linkType} onValueChange={(v) => setLinkType(v as typeof linkType)}>
                    <SelectTrigger aria-label="Link type"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">None</SelectItem><SelectItem value="task">Task</SelectItem><SelectItem value="habit">Habit</SelectItem><SelectItem value="goal">Goal</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5"><Label htmlFor="focus-link-id">Linked ID</Label><Input id="focus-link-id" value={linkId} onChange={(e) => setLinkId(e.target.value)} placeholder="Entity ID" disabled={linkType === "none"} /></div>
              </div>
              <div>
                <Button onClick={() => start.mutate({ kind, label: label.trim() || null, linkedEntityType: linkType === "none" ? null : linkType, linkedEntityId: linkType === "none" ? null : (linkId.trim() || null), note: note.trim() || null })} disabled={start.isPending || (linkType !== "none" && !linkId.trim())}><Play className="size-4" /> Start session</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader><CardTitle className="text-base">Session history</CardTitle><CardDescription>Recent sessions (most recent first).</CardDescription></CardHeader>
        <CardContent>
          {isLoading ? <div className="h-24 animate-pulse rounded bg-muted" /> : isError ? <p className="text-sm text-destructive">Could not load focus sessions.</p> : sessions.length === 0 ? <p className="text-sm text-muted-foreground">No focus sessions yet.</p> : (
            <div className="space-y-2">
              {sessions.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{s.label || (s.kind === "break" ? "Break" : "Focus")}</span>
                      <Badge variant="secondary">{s.status}</Badge>
                      <span className="text-muted-foreground">{fmtSeconds(elapsedFocusSeconds(s, now))}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {new Date(s.startedAt).toLocaleString()}{s.endedAt ? ` → ${new Date(s.endedAt).toLocaleString()}` : ""}{s.linkedEntityType ? ` · ${s.linkedEntityType}:${s.linkedEntityId}` : ""}{s.note ? ` · ${s.note}` : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
