"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Pause, Play, Square, XCircle } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/stat-card";
import { elapsedFocusSeconds } from "@/domain/focus";
import { apiFetch } from "@/lib/api";
import { useFocus, useFocusAction, useStartFocus } from "@/lib/hooks/use-focus";
import { LinkedEntityPicker } from "@/components/focus/linked-entity-picker";
import { scopedRequest, useHabits } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

function fmtSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${sec}s`;
}

function fmtClock(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export default function FocusPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useFocus(userId);
  const { habits } = useHabits(userId);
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
          // No GET habit-detail endpoint; resolve from the bootstrap habit list.
          const habit = habits.find((candidate) => candidate.id === id);
          if (!cancelled) {
            if (habit) setLinkValidation({ status: "valid", resolvedLabel: habit.name });
            else setLinkValidation({ status: "invalid", message: `Linked ${type} was not found or is not accessible. Remove or correct the link before starting.` });
          }
        }
      } catch {
        if (!cancelled) setLinkValidation({ status: "invalid", message: `Linked ${type} was not found or is not accessible. Remove or correct the link before starting.` });
      }
    })();
    return () => { cancelled = true; };
  }, [linkType, linkId, userId, habits]);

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
  const running = active?.status === "running";

  return (
    <div className={cn("space-y-6", styles.page)}>
      <PageHeader
        eyebrow="Focus"
        title="Focus"
        description="Protect one block of attention at a time. Sessions never auto-complete linked tasks or goals; reaching a linked timer habit's target logs its check-in."
      />

      {handoffIntent && handoffHref ? (
        <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-wash)] px-4 py-3 text-sm">
          <p className="font-medium">Focus handoff preserved</p>
          <p className="mt-1 text-sm text-muted-foreground">
            You opened Focus for {handoffIntent.type} {handoffName ? `“${handoffName}”` : ""}. The current session is still active and was not changed.
          </p>
          {linkValidation.status === "invalid" ? <p className="mt-2 text-xs text-destructive">{linkValidation.message ?? "Linked record is not accessible."}</p> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild><Link href={handoffHref}>Open intended {handoffIntent.type}</Link></Button>
            <Button variant="ghost" size="sm" onClick={() => { setHandoffIntent(null); setLinkType("none"); setLinkId(""); setLinkValidation({ status: "idle" }); }}>Dismiss</Button>
          </div>
        </div>
      ) : null}

      {/* The hero timer. */}
      <Card className="overflow-hidden">
        <div data-workspace-tone="ink" className="bg-[var(--ink)] px-6 py-10 text-center text-[var(--cream)] sm:px-10 sm:py-14">
          <div className="flex items-center justify-center gap-2">
            <span
              className={cn(
                "size-2 rounded-full",
                active ? (running ? "animate-pulse bg-[var(--ws-on-ink-accent)]" : "bg-[var(--ws-on-ink-warning)]") : "bg-[var(--ws-on-ink-muted)]"
              )}
              aria-hidden="true"
            />
            <span className="text-[0.6875rem] font-semibold tracking-[0.18em] text-[var(--ws-on-ink-muted)] uppercase">
              {active ? (running ? "Running" : "Paused") : "Ready"}
            </span>
          </div>

          <p className="mt-6 font-serif text-[clamp(3.75rem,15vw,7rem)] leading-none font-medium tracking-[-0.04em] tabular-nums">
            {active ? fmtClock(activeElapsed) : "00:00"}
          </p>

          <p className="mt-4 text-sm text-[var(--ws-on-ink-muted)]">
            {active
              ? `${active.kind === "break" ? "Break" : "Focus"}${active.label ? ` · ${active.label}` : ""}`
              : "No session running. Start when you are ready."}
          </p>

          {active?.linkedEntityType && active.linkedEntityId ? (
            <p className="mt-1 text-xs text-[var(--ws-on-ink-muted)]">
              Linked to{" "}
              <Link
                className="underline underline-offset-2 hover:text-[var(--cream)]"
                href={active.linkedEntityType === "task" ? `/app/tasks/${active.linkedEntityId}` : active.linkedEntityType === "goal" ? `/app/goals/${active.linkedEntityId}` : "/app/habits"}
              >
                {active.linkedEntityType}
              </Link>
            </p>
          ) : null}

          {active ? (
            <div className="mx-auto mt-8 flex max-w-xl flex-wrap items-center justify-center gap-2">
              {running ? (
                <Button size="lg" variant="secondary" onClick={() => action.mutate({ id: active.id, action: "pause" })} disabled={action.isPending}>
                  <Pause className="size-4" /> Pause
                </Button>
              ) : (
                <Button size="lg" onClick={() => action.mutate({ id: active.id, action: "resume" })} disabled={action.isPending}>
                  <Play className="size-4" /> Resume
                </Button>
              )}
              <Button size="lg" onClick={() => action.mutate({ id: active.id, action: "complete", note: note.trim() || null })} disabled={action.isPending}>
                <Square className="size-4" /> Complete
              </Button>
              <Button
                size="lg"
                variant="ghost"
                className="text-[var(--ws-on-ink-muted)] hover:bg-white/10 hover:text-[var(--cream)]"
                onClick={() => { if (window.confirm("Cancel this session?")) action.mutate({ id: active.id, action: "cancel", note: note.trim() || null }); }}
                disabled={action.isPending}
              >
                <XCircle className="size-4" /> Cancel
              </Button>
            </div>
          ) : (
            <div className="mx-auto mt-8 flex max-w-xl justify-center">
              <Button
                size="lg"
                onClick={() => start.mutate({ kind, label: label.trim() || null, linkedEntityType: linkType === "none" ? null : linkType, linkedEntityId: linkType === "none" ? null : (linkId.trim() || null), note: note.trim() || null })}
                disabled={start.isPending || (linkType !== "none" && !linkId.trim()) || linkValidation.status === "invalid" || linkValidation.status === "checking"}
              >
                <Play className="size-4" /> Start session
              </Button>
            </div>
          )}
        </div>

        {active ? (
          <CardContent className="space-y-2 pt-5">
            <Label htmlFor="focus-note">Session note (optional)</Label>
            <Input id="focus-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you work on?" maxLength={2000} />
            <p className="text-xs text-muted-foreground">Completing a session does not auto-complete linked tasks or goals. Timer habits are logged when the session reaches their target.</p>
          </CardContent>
        ) : (
          <CardContent className="grid gap-4 pt-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="focus-label">Label (optional)</Label><Input id="focus-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Deep work, study..." maxLength={160} /></div>
              <div className="grid gap-1.5">
                <Label>Type</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as "focus" | "break")}>
                  <SelectTrigger aria-label="Session type"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="focus">Focus</SelectItem><SelectItem value="break">Break</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
              <div className="grid gap-1.5 self-start">
                <Label>Link (optional)</Label>
                <Select value={linkType} onValueChange={(v) => { setLinkType(v as typeof linkType); if (v === "none") { setLinkId(""); setHandoffIntent(null); setLinkValidation({ status: "idle" }); } }}>
                  <SelectTrigger aria-label="Link type"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="none">None</SelectItem><SelectItem value="task">Task</SelectItem><SelectItem value="habit">Habit</SelectItem><SelectItem value="goal">Goal</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="focus-linked-record">Linked record</Label>
                <LinkedEntityPicker
                  userId={userId}
                  type={linkType}
                  value={linkId}
                  resolvedLabel={linkValidation.resolvedLabel}
                  onChange={(id) => { setLinkId(id); setHandoffIntent(null); }}
                />
              </div>
            </div>
            {linkType !== "none" && linkId.trim() ? (
              <div className="text-xs">
                {linkValidation.status === "checking" ? <p className="text-muted-foreground">Checking linked {linkType}…</p> : null}
                {linkValidation.status === "valid" ? <p className="text-muted-foreground">Linked {linkType}{linkValidation.resolvedLabel ? `: ${linkValidation.resolvedLabel}` : ""} found.</p> : null}
                {linkValidation.status === "invalid" ? (
                  <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                    <p className="text-destructive">{linkValidation.message ?? "Linked record is not accessible."}</p>
                    <div className="mt-2 flex gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => { setLinkType("none"); setLinkId(""); setHandoffIntent(null); setLinkValidation({ status: "idle" }); }}>Remove link</Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        <StatCard label="Today" value={fmtSeconds(summary?.todaySeconds ?? 0)} detail={`${summary?.completedToday ?? 0} completed sessions`} />
        <StatCard label="This week" value={fmtSeconds(summary?.weekSeconds ?? 0)} detail={`${summary?.completedThisWeek ?? 0} completed sessions`} />
        <StatCard
          label="Active"
          value={active ? fmtClock(activeElapsed) : "None"}
          detail={active ? `${active.kind} · ${active.status}` : "Start a session when ready."}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-xl">Session history</CardTitle>
          <p className="text-sm text-muted-foreground">Most recent first.</p>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <RowsSkeleton rows={3} />
          ) : isError ? (
            <p className="text-sm text-destructive">Could not load focus sessions.</p>
          ) : sessions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No focus sessions yet.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {sessions.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{s.label || (s.kind === "break" ? "Break" : "Focus")}</span>
                      <Badge variant="secondary">{s.status}</Badge>
                      <span className="text-sm text-muted-foreground tabular-nums">{fmtSeconds(elapsedFocusSeconds(s, now))}</span>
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
