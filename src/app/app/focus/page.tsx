"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Pause, Play, Square, XCircle } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { elapsedFocusSeconds } from "@/domain/focus";
import { apiFetch } from "@/lib/api";
import { useFocus, useFocusAction, useStartFocus } from "@/lib/hooks/use-focus";
import { scopedRequest } from "@/lib/hooks/use-workspace";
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
  const [handoffIntent, setHandoffIntent] = useState<{ type: "task" | "habit" | "goal"; id: string; label: string | null } | null>(null);
  const [linkValidation, setLinkValidation] = useState<{ status: "idle" | "checking" | "valid" | "invalid"; message?: string; resolvedLabel?: string } >({ status: "idle" });

  useEffect(() => {
    if (linkType === "none" || !linkId.trim()) {
      setLinkValidation({ status: "idle" });
      return;
    }
    const type = linkType;
    const id = linkId.trim();
    let cancelled = false;
    setLinkValidation({ status: "checking" });
    (async () => {
      try {
        if (type === "task") {
          const res = await apiFetch<{ task: { title?: string } }>(`/api/workspace/tasks/${encodeURIComponent(id)}`, scopedRequest(userId));
          if (!cancelled) setLinkValidation({ status: "valid", resolvedLabel: res.task?.title });
        } else if (type === "goal") {
          const res = await apiFetch<{ goal: { title?: string } }>(`/api/workspace/goals/${encodeURIComponent(id)}`, scopedRequest(userId));
          if (!cancelled) setLinkValidation({ status: "valid", resolvedLabel: res.goal?.title });
        } else {
          const res = await apiFetch<{ habit: { title?: string } }>(`/api/workspace/habits/${encodeURIComponent(id)}`, scopedRequest(userId));
          if (!cancelled) setLinkValidation({ status: "valid", resolvedLabel: res.habit?.title });
        }
      } catch {
        if (!cancelled) setLinkValidation({ status: "invalid", message: `Linked ${type} was not found or is not accessible. Remove or correct the link before starting.` });
      }
    })();
    return () => { cancelled = true; };
  }, [linkType, linkId, userId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("linkedEntityType");
    const id = params.get("linkedEntityId");
    const presetLabel = params.get("label");
    if ((t === "task" || t === "habit" || t === "goal") && id) {
      setLinkType(t);
      setLinkId(id);
      setHandoffIntent({ type: t, id, label: presetLabel });
    }
    if (presetLabel) setLabel(presetLabel);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const active = data?.active ?? null;
  const sessions = data?.sessions ?? [];
  const summary = data?.summary;

  const activeElapsed = useMemo(() => (active ? elapsedFocusSeconds(active, now) : 0), [active, now]);
  const handoffHref = handoffIntent ? (handoffIntent.type === "task" ? `/app/tasks/${handoffIntent.id}` : handoffIntent.type === "goal" ? `/app/goals/${handoffIntent.id}` : `/app/habits/${handoffIntent.id}`) : null;
  const handoffName = handoffIntent ? (linkValidation.resolvedLabel || handoffIntent.label || handoffIntent.type) : null;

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
              {handoffIntent && handoffHref ? (
                <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                  <p className="font-medium">Focus handoff preserved</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    You opened Focus for {handoffIntent.type} {handoffName ? `“${handoffName}”` : ""}. The current session is still active and was not changed.
                    Finish, pause, or cancel it before starting a new linked session.
                  </p>
                  {linkValidation.status === "invalid" ? <p className="mt-2 text-xs text-destructive">{linkValidation.message ?? "Linked record is not accessible."}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" asChild><Link href={handoffHref}>Open intended {handoffIntent.type}</Link></Button>
                    <Button variant="ghost" size="sm" onClick={() => { setHandoffIntent(null); setLinkType("none"); setLinkId(""); setLinkValidation({ status: "idle" }); }}>Dismiss</Button>
                  </div>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={active.status === "running" ? "default" : "secondary"}>{active.status}</Badge>
                <span className="text-sm font-medium">{active.label || (active.kind === "break" ? "Break" : "Focus session")}</span>
                {active.linkedEntityType && active.linkedEntityId ? (
                  <span className="text-xs text-muted-foreground">
                    Linked: {active.linkedEntityType === "task" ? <Link className="underline underline-offset-2" href={`/app/tasks/${active.linkedEntityId}`}>task</Link> : active.linkedEntityType === "goal" ? <Link className="underline underline-offset-2" href={`/app/goals/${active.linkedEntityId}`}>goal</Link> : <Link className="underline underline-offset-2" href="/app/habits">habit</Link>}
                  </span>
                ) : null}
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
                  <Select value={linkType} onValueChange={(v) => { setLinkType(v as typeof linkType); if (v === "none") { setLinkId(""); setHandoffIntent(null); setLinkValidation({ status: "idle" }); } }}>
                    <SelectTrigger aria-label="Link type"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">None</SelectItem><SelectItem value="task">Task</SelectItem><SelectItem value="habit">Habit</SelectItem><SelectItem value="goal">Goal</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5"><Label htmlFor="focus-link-id">Linked ID</Label><Input id="focus-link-id" value={linkId} onChange={(e) => { setLinkId(e.target.value); setHandoffIntent(null); }} placeholder="Entity ID" disabled={linkType === "none"} /></div>
              </div>
              {linkType !== "none" && linkId.trim() ? (
                <div className="text-xs">
                  {linkValidation.status === "checking" ? <p className="text-muted-foreground">Checking linked {linkType}…</p> : null}
                  {linkValidation.status === "valid" ? <p className="text-muted-foreground">Linked {linkType}{linkValidation.resolvedLabel ? `: ${linkValidation.resolvedLabel}` : ""} found.</p> : null}
                  {linkValidation.status === "invalid" ? (
                    <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2">
                      <p className="text-destructive">{linkValidation.message ?? "Linked record is not accessible."}</p>
                      <div className="mt-2 flex gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => { setLinkType("none"); setLinkId(""); setHandoffIntent(null); setLinkValidation({ status: "idle" }); }}>Remove link</Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div>
                <Button onClick={() => start.mutate({ kind, label: label.trim() || null, linkedEntityType: linkType === "none" ? null : linkType, linkedEntityId: linkType === "none" ? null : (linkId.trim() || null), note: note.trim() || null })} disabled={start.isPending || (linkType !== "none" && !linkId.trim()) || linkValidation.status === "invalid" || linkValidation.status === "checking"}><Play className="size-4" /> Start session</Button>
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
                      {new Date(s.startedAt).toLocaleString()}{s.endedAt ? ` → ${new Date(s.endedAt).toLocaleString()}` : ""}
                      {s.linkedEntityType && s.linkedEntityId ? (
                        <> · {s.linkedEntityType === "task" ? <Link className="underline underline-offset-2" href={`/app/tasks/${s.linkedEntityId}`}>task</Link> : s.linkedEntityType === "goal" ? <Link className="underline underline-offset-2" href={`/app/goals/${s.linkedEntityId}`}>goal</Link> : <Link className="underline underline-offset-2" href="/app/habits">habit</Link>}</>
                      ) : null}
                      {s.note ? ` · ${s.note}` : ""}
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
