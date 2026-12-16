"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  BarChart3,
  CheckCircle2,
  Pause,
  Play,
  Sprout,
  Square,
  WalletCards,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { elapsedFocusSeconds, focusSecondsByDay, focusWorkSeconds, type FocusSession } from "@/domain/focus";
import {
  CONQUEST_PILLARS,
  CONQUEST_PILLAR_META,
  resolvePillarForCategory,
  type ConquestPillar,
} from "@/domain/conquest";
import { addDays, localDateForInstant } from "@/domain/schedule";
import { apiFetch } from "@/lib/api";
import { useFocus, useFocusAction, useStartFocus } from "@/lib/hooks/use-focus";
import { LinkedEntityPicker } from "@/components/focus/linked-entity-picker";
import { scopedRequest, useHabits } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";
import focusStyles from "./focus.module.css";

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

function fmtMinutesLabel(totalSeconds: number): string {
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

const PILLAR_ICONS: Record<ConquestPillar, LucideIcon> = {
  physical: CheckCircle2,
  mental: BarChart3,
  financial: WalletCards,
  spiritual: Sprout,
};

const PILLAR_TINTS: Record<ConquestPillar, { bg: string; fg: string; dot: string }> = {
  physical: { bg: "#dceadf", fg: "#1f4f37", dot: "#2b6648" },
  mental: { bg: "#dfe6f5", fg: "#263f78", dot: "#34569a" },
  financial: { bg: "#ede2cc", fg: "#5e3b0d", dot: "#7a4e14" },
  spiritual: { bg: "#e6dff4", fg: "#4a2f85", dot: "#6445a6" },
};

const LENGTH_PRESETS = [10, 15, 25, 50] as const;

interface FocusSettings {
  dailyGoalMinutes: number;
  shortBreaks: boolean;
  ambientSound: boolean;
  quietMode: boolean;
}

const DEFAULT_SETTINGS: FocusSettings = {
  dailyGoalMinutes: 25,
  shortBreaks: true,
  ambientSound: false,
  quietMode: true,
};

function settingsKey(userId: string) {
  return `ethos:focus-settings:v1:${userId}`;
}

export default function FocusPage() {
  const userId = useWorkspaceUserId();
  const { data, isLoading, isError } = useFocus(userId);
  const { habits, user } = useHabits(userId);
  const start = useStartFocus(userId);
  const action = useFocusAction(userId);
  const [now, setNow] = useState(() => new Date());
  const [label, setLabel] = useState("");
  const [linkType, setLinkType] = useState<"none" | "task" | "habit" | "goal">("none");
  const [linkId, setLinkId] = useState("");
  const [note, setNote] = useState("");
  const [handoffIntent, setHandoffIntent] = useState<{ type: "task" | "habit" | "goal"; id: string; label: string | null } | null>(null);
  const [linkValidation, setLinkValidation] = useState<{ status: "idle" | "checking" | "valid" | "invalid"; key?: string; message?: string; resolvedLabel?: string }>({ status: "idle" });
  const [lengthPreset, setLengthPreset] = useState<number | "custom">(25);
  const [customMinutes, setCustomMinutes] = useState("30");
  const [selectedPillar, setSelectedPillar] = useState<ConquestPillar>("physical");
  const [pillarTouched, setPillarTouched] = useState(false);
  const [pickerOpen, setPickerOpen] = useState<"none" | "habit" | "task">("none");
  const [breakTip, setBreakTip] = useState(false);
  const audioRef = useRef<{ ctx: AudioContext; source: AudioBufferSourceNode; gain: GainNode } | null>(null);

  // Session settings live in localStorage (device-local, like the weekly
  // reflection journal) and read through useSyncExternalStore so server and
  // first client render agree on defaults.
  const settingsKeyForUser = settingsKey(userId);
  const subscribeSettings = useCallback((onChange: () => void) => {
    window.addEventListener("storage", onChange);
    window.addEventListener("ethos:focus-settings", onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener("ethos:focus-settings", onChange);
    };
  }, []);
  const settingsRaw = useSyncExternalStore(
    subscribeSettings,
    () => {
      try { return window.localStorage.getItem(settingsKeyForUser); } catch { return null; }
    },
    () => null,
  );
  const settings = useMemo<FocusSettings>(() => {
    if (!settingsRaw) return DEFAULT_SETTINGS;
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(settingsRaw) as Partial<FocusSettings>) };
    } catch {
      return DEFAULT_SETTINGS;
    }
  }, [settingsRaw]);
  const updateSettings = useCallback((patch: Partial<FocusSettings>) => {
    try {
      const current = { ...DEFAULT_SETTINGS, ...(JSON.parse(window.localStorage.getItem(settingsKey(userId)) ?? "{}") as Partial<FocusSettings>) };
      window.localStorage.setItem(settingsKey(userId), JSON.stringify({ ...current, ...patch }));
    } catch {
      // Storage unavailable: settings apply for this visit only.
    }
    window.dispatchEvent(new Event("ethos:focus-settings"));
  }, [userId]);

  const activeLinkKey = linkType === "none" || !linkId.trim() ? null : `${linkType}:${linkId.trim()}`;

  useEffect(() => {
    if (!activeLinkKey) return;
    const type = linkType;
    const id = linkId.trim();
    if (type === "none") return;
    let cancelled = false;
    (async () => {
      try {
        if (type === "task") {
          const res = await apiFetch<{ task: { title?: string } }>(`/api/workspace/tasks/${encodeURIComponent(id)}`, scopedRequest(userId));
          if (!cancelled) setLinkValidation({ status: "valid", key: activeLinkKey, resolvedLabel: res.task?.title });
        } else if (type === "goal") {
          const res = await apiFetch<{ goal: { title?: string } }>(`/api/workspace/goals/${encodeURIComponent(id)}`, scopedRequest(userId));
          if (!cancelled) setLinkValidation({ status: "valid", key: activeLinkKey, resolvedLabel: res.goal?.title });
        } else {
          // No GET habit-detail endpoint; resolve from the bootstrap habit list.
          const habit = habits.find((candidate) => candidate.id === id);
          if (!cancelled) {
            if (habit) setLinkValidation({ status: "valid", key: activeLinkKey, resolvedLabel: habit.name });
            else setLinkValidation({ status: "invalid", key: activeLinkKey, message: `Linked ${type} was not found or is not accessible. Remove or correct the link before starting.` });
          }
        }
      } catch {
        if (!cancelled) setLinkValidation({ status: "invalid", key: activeLinkKey, message: `Linked ${type} was not found or is not accessible. Remove or correct the link before starting.` });
      }
    })();
    return () => { cancelled = true; };
  }, [activeLinkKey, linkType, linkId, userId, habits]);

  const effectiveLinkValidation: { status: "idle" | "checking" | "valid" | "invalid"; message?: string; resolvedLabel?: string } =
    !activeLinkKey
      ? { status: "idle" }
      : linkValidation.key === activeLinkKey
        ? linkValidation
        : { status: "checking" };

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
  const sessions = useMemo(() => data?.sessions ?? [], [data]);
  const summary = data?.summary;

  const activeElapsed = useMemo(() => (active ? elapsedFocusSeconds(active, now) : 0), [active, now]);
  const handoffHref = handoffIntent ? (handoffIntent.type === "task" ? `/app/tasks/${handoffIntent.id}` : handoffIntent.type === "goal" ? `/app/goals/${handoffIntent.id}` : `/app/habits/${handoffIntent.id}`) : null;
  const handoffName = handoffIntent ? (effectiveLinkValidation.resolvedLabel || handoffIntent.label || handoffIntent.type) : null;
  const running = active?.status === "running";

  const timezone = user?.timezone ?? "UTC";
  const todayLocal = localDateForInstant(now, timezone, 0);
  const habitById = useMemo(() => new Map(habits.map((h) => [h.id, h])), [habits]);
  const timerHabits = useMemo(
    () => habits.filter((h) => h.isActive && h.kind === "timer"),
    [habits],
  );
  const pillarHabitCounts = useMemo(() => {
    const counts = new Map<ConquestPillar, number>();
    for (const habit of habits.filter((h) => h.isActive)) {
      const pillar = resolvePillarForCategory(habit.category);
      if (pillar) counts.set(pillar, (counts.get(pillar) ?? 0) + 1);
    }
    return counts;
  }, [habits]);
  const weeklyMinutesByPillar = useMemo(() => {
    const from = addDays(todayLocal, -6);
    const totals = new Map<ConquestPillar, number>();
    for (const session of sessions) {
      if (session.kind !== "focus" || session.status === "cancelled") continue;
      const day = localDateForInstant(new Date(session.startedAt), timezone, 0);
      if (day < from || day > todayLocal) continue;
      if (session.linkedEntityType !== "habit" || !session.linkedEntityId) continue;
      const habit = habitById.get(session.linkedEntityId);
      if (!habit) continue;
      const pillar = resolvePillarForCategory(habit.category);
      if (!pillar) continue;
      totals.set(pillar, (totals.get(pillar) ?? 0) + focusWorkSeconds(session, now));
    }
    return totals;
  }, [sessions, habitById, todayLocal, timezone, now]);

  // Default the selected area to the active session's pillar (or the first
  // pillar with timer habits) until the user picks one explicitly.
  const activeHabitForPillar = active?.linkedEntityType === "habit" && active.linkedEntityId ? habitById.get(active.linkedEntityId) : undefined;
  const activePillar = activeHabitForPillar ? resolvePillarForCategory(activeHabitForPillar.category) : null;
  const defaultPillar =
    activePillar ??
    CONQUEST_PILLARS.find((pillar) => timerHabits.some((h) => resolvePillarForCategory(h.category) === pillar)) ??
    "physical";
  const effectivePillar = pillarTouched ? selectedPillar : defaultPillar;

  const selectedMinutes = Math.min(
    480,
    Math.max(1, lengthPreset === "custom" ? Number.parseInt(customMinutes, 10) || 25 : lengthPreset),
  );
  const targetSeconds = (active?.targetMinutes ?? selectedMinutes) * 60;
  const ringProgress = targetSeconds > 0 ? Math.min(1, activeElapsed / targetSeconds) : 0;
  const RING_R = 104;
  const ringCircumference = 2 * Math.PI * RING_R;

  const weekBuckets = useMemo(
    () => focusSecondsByDay(sessions, { endDate: todayLocal, timezone, now }),
    [sessions, todayLocal, timezone, now],
  );
  const weekTotalSeconds = weekBuckets.reduce((sum, b) => sum + b.seconds, 0);
  const goalSeconds = Math.max(60, settings.dailyGoalMinutes * 60);
  const chartMax = Math.max(goalSeconds, ...weekBuckets.map((b) => b.seconds), 1);

  const stopRain = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audioRef.current = null;
    try {
      audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.08);
      const { source, ctx } = audio;
      window.setTimeout(() => {
        try { source.stop(); } catch { /* already stopped */ }
        void ctx.close().catch(() => undefined);
      }, 300);
    } catch {
      // Audio cleanup is best-effort.
    }
  }, []);

  // Ambient sound: soft rain from filtered noise while a session runs.
  useEffect(() => {
    if (!settings.ambientSound || !running) {
      stopRain();
      return;
    }
    if (audioRef.current) return;
    try {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const length = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const channel = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        channel[i] = last * 3.2;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 480;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.11, ctx.currentTime, 0.4);
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start();
      audioRef.current = { ctx, source, gain };
    } catch {
      // Ambient audio is optional; fail quietly and keep focusing.
    }
  }, [settings.ambientSound, running, stopRain]);

  useEffect(() => () => stopRain(), [stopRain]);

  // Quiet mode: while a session runs, Today nudges stay silent.
  useEffect(() => {
    try {
      if (settings.quietMode && running) window.localStorage.setItem("ethos:focus-quiet", "1");
      else window.localStorage.removeItem("ethos:focus-quiet");
    } catch {
      // Storage unavailable: nudges behave normally.
    }
    return () => {
      try { window.localStorage.removeItem("ethos:focus-quiet"); } catch { /* noop */ }
    };
  }, [settings.quietMode, running]);

  const linkedHabitName = linkType === "habit" && linkId ? habitById.get(linkId)?.name : undefined;
  const startLabel = label.trim() || linkedHabitName || effectiveLinkValidation.resolvedLabel || null;

  async function handleComplete() {
    if (!active) return;
    const wasBreak = active.kind === "break";
    await action.mutateAsync({ id: active.id, action: "complete", note: note.trim() || null });
    setNote("");
    if (!wasBreak && settings.shortBreaks) setBreakTip(true);
  }

  function startSession(input: Parameters<typeof start.mutate>[0]) {
    start.mutate(input);
  }

  function pillarOfSession(session: FocusSession): ConquestPillar | null {
    if (session.linkedEntityType !== "habit" || !session.linkedEntityId) return null;
    const habit = habitById.get(session.linkedEntityId);
    return habit ? resolvePillarForCategory(habit.category) : null;
  }

  if (isLoading && !data) {
    return (
      <div className={cn("space-y-6", styles.page)} role="status" aria-label="Loading focus">
        <PageHeader eyebrow="Focus" title="Focus" description="Protect one block of attention at a time. Sessions never auto-complete linked tasks or goals; reaching a linked timer habit's target logs its check-in." />
        <Skeleton aria-hidden="true" className="h-28 rounded-xl" />
        <Skeleton aria-hidden="true" className="h-[30rem] rounded-xl" />
        <RowsSkeleton rows={3} />
      </div>
    );
  }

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
          {effectiveLinkValidation.status === "invalid" ? <p className="mt-2 text-xs text-destructive">{effectiveLinkValidation.message ?? "Linked record is not accessible."}</p> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild><Link href={handoffHref}>Open intended {handoffIntent.type}</Link></Button>
            <Button variant="ghost" size="sm" onClick={() => { setHandoffIntent(null); setLinkType("none"); setLinkId(""); setLinkValidation({ status: "idle" }); }}>Dismiss</Button>
          </div>
        </div>
      ) : null}

      {/* Focus areas */}
      <section aria-labelledby="focus-areas-title">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="focus-areas-title" className="font-serif text-2xl font-medium">Focus areas</h2>
            <p className="mt-1 text-sm text-muted-foreground">Choose what this session is for.</p>
          </div>
          <Link href="/app/analytics" className="text-sm font-medium text-[var(--label-accent)] underline-offset-4 hover:underline">
            Manage areas
          </Link>
        </div>
        <div className={focusStyles.areasGrid} role="radiogroup" aria-label="Focus area">
          {CONQUEST_PILLARS.map((pillar) => {
            const Icon = PILLAR_ICONS[pillar];
            const tint = PILLAR_TINTS[pillar];
            const count = pillarHabitCounts.get(pillar) ?? 0;
            const minutes = Math.round((weeklyMinutesByPillar.get(pillar) ?? 0) / 60);
            const selected = effectivePillar === pillar && !active;
            return (
              <button
                key={pillar}
                type="button"
                role="radio"
                aria-checked={selected}
                className={cn(focusStyles.areaCard, selected && focusStyles.areaCardSelected)}
                onClick={() => { setSelectedPillar(pillar); setPillarTouched(true); }}
              >
                <span className={focusStyles.areaIcon} style={{ backgroundColor: tint.bg, color: tint.fg }} aria-hidden="true">
                  <Icon />
                </span>
                <p className={focusStyles.areaName}>{CONQUEST_PILLAR_META[pillar].label}</p>
                <p className={focusStyles.areaMeta}>
                  {minutes}m this week
                  <br />
                  {count === 0 ? "No habits" : `${count} habit${count === 1 ? "" : "s"}`}
                </p>
              </button>
            );
          })}
        </div>

        <div className={focusStyles.chipsRow}>
          <span className={focusStyles.chipsLabel}>Focusing on</span>
          {timerHabits
            .filter((habit) => resolvePillarForCategory(habit.category) === effectivePillar)
            .map((habit) => {
              const selected = linkType === "habit" && linkId === habit.id;
              return (
                <button
                  key={habit.id}
                  type="button"
                  aria-pressed={selected}
                  className={cn(focusStyles.linkChip, selected && focusStyles.linkChipSelected)}
                  onClick={() => {
                    if (selected) {
                      setLinkType("none");
                      setLinkId("");
                      setPickerOpen("none");
                    } else {
                      setLinkType("habit");
                      setLinkId(habit.id);
                      setPickerOpen("none");
                      if (!label.trim()) setLabel(habit.name);
                      setHandoffIntent(null);
                    }
                  }}
                >
                  {habit.name} · timer habit
                </button>
              );
            })}
          <button
            type="button"
            aria-expanded={pickerOpen === "habit"}
            className={cn(
              focusStyles.linkChip,
              focusStyles.linkChipTask,
              linkType === "habit" && !timerHabits.some((h) => h.id === linkId && resolvePillarForCategory(h.category) === effectivePillar) && focusStyles.linkChipSelected,
            )}
            onClick={() => {
              if (pickerOpen === "habit") {
                setPickerOpen("none");
              } else {
                if (linkType !== "habit") {
                  setLinkType("habit");
                  setLinkId("");
                }
                setPickerOpen("habit");
                setHandoffIntent(null);
              }
            }}
          >
            {linkType === "habit" && linkedHabitName ? `Habit: ${linkedHabitName}` : "+ Tag a habit"}
          </button>
          <button
            type="button"
            aria-expanded={pickerOpen === "task"}
            className={cn(focusStyles.linkChip, focusStyles.linkChipTask, linkType === "task" && focusStyles.linkChipSelected)}
            onClick={() => {
              if (pickerOpen === "task") {
                setPickerOpen("none");
              } else {
                if (linkType !== "task") {
                  setLinkType("task");
                  setLinkId("");
                }
                setPickerOpen("task");
                setHandoffIntent(null);
              }
            }}
          >
            {linkType === "task" && effectiveLinkValidation.resolvedLabel ? `Task: ${effectiveLinkValidation.resolvedLabel}` : "+ Link a task"}
          </button>
        </div>
        {pickerOpen === "habit" ? (
          <div className="mt-3 max-w-md">
            <Label htmlFor="focus-linked-record">Tag a habit</Label>
            <LinkedEntityPicker
              userId={userId}
              type="habit"
              value={linkType === "habit" ? linkId : ""}
              resolvedLabel={linkedHabitName ?? effectiveLinkValidation.resolvedLabel}
              onChange={(id) => {
                if (!id) {
                  setLinkType("none");
                  setLinkId("");
                } else {
                  setLinkType("habit");
                  setLinkId(id);
                  const picked = habitById.get(id);
                  if (picked && !label.trim()) setLabel(picked.name);
                  setPickerOpen("none");
                }
                setHandoffIntent(null);
              }}
            />
          </div>
        ) : null}
        {pickerOpen === "task" ? (
          <div className="mt-3 max-w-md">
            <Label htmlFor="focus-linked-record">Linked task</Label>
            <LinkedEntityPicker
              userId={userId}
              type="task"
              value={linkType === "task" ? linkId : ""}
              resolvedLabel={effectiveLinkValidation.resolvedLabel}
              onChange={(id) => {
                if (!id) {
                  setLinkType("none");
                  setLinkId("");
                } else {
                  setLinkType("task");
                  setLinkId(id);
                  setPickerOpen("none");
                }
                setHandoffIntent(null);
              }}
            />
          </div>
        ) : null}
        {linkValidityNote(linkType, effectiveLinkValidation)}
      </section>

      <div className={focusStyles.layoutGrid}>
        <div className={focusStyles.mainCol}>
          {/* Timer */}
          <Card className="overflow-hidden">
            <div data-workspace-tone="ink" className={focusStyles.timerPanel}>
              <div className={focusStyles.timerStatus}>
                <span
                  aria-hidden="true"
                  className={cn(focusStyles.timerStatusDot, running && focusStyles.timerStatusDotRunning)}
                />
                {active ? (running ? "Running" : "Paused") : "Ready"}
              </div>

              <div className={focusStyles.ringWrap}>
                <svg viewBox="0 0 240 240" className={focusStyles.ringSvg} aria-hidden="true">
                  <circle cx="120" cy="120" r={RING_R} className={focusStyles.ringTrack} />
                  <circle
                    cx="120"
                    cy="120"
                    r={RING_R}
                    className={focusStyles.ringFill}
                    strokeDasharray={`${Math.round(ringProgress * ringCircumference)} ${Math.round(ringCircumference)}`}
                  />
                </svg>
                <div className={focusStyles.ringCenter}>
                  <p className={focusStyles.timerTime}>{active ? fmtClock(activeElapsed) : fmtClock(0)}</p>
                  <p className={focusStyles.timerSub}>
                    {active
                      ? `${active.kind === "break" ? "Break" : "Focus"}${active.label ? ` · ${active.label}` : ""}`
                      : "Choose a length and press Start."}
                    {active?.linkedEntityType && active.linkedEntityId ? (
                      <>
                        <br />
                        Linked to{" "}
                        <Link
                          href={active.linkedEntityType === "task" ? `/app/tasks/${active.linkedEntityId}` : active.linkedEntityType === "goal" ? `/app/goals/${active.linkedEntityId}` : `/app/habits/${active.linkedEntityId}`}
                        >
                          {active.linkedEntityType === "habit"
                            ? (habitById.get(active.linkedEntityId)?.name ?? "habit")
                            : active.linkedEntityType}
                        </Link>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>

              {active ? (
                <div className={focusStyles.timerActions}>
                  {running ? (
                    <Button size="lg" variant="secondary" onClick={() => action.mutate({ id: active.id, action: "pause" })} disabled={action.isPending}>
                      <Pause className="size-4" /> Pause
                    </Button>
                  ) : (
                    <Button size="lg" onClick={() => action.mutate({ id: active.id, action: "resume" })} disabled={action.isPending}>
                      <Play className="size-4" /> Resume
                    </Button>
                  )}
                  <Button size="lg" variant="secondary" onClick={() => void handleComplete()} disabled={action.isPending}>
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
                <div className={focusStyles.timerActions}>
                  <Button
                    size="lg"
                    onClick={() => startSession({ kind: "focus", label: startLabel, linkedEntityType: linkType === "none" ? null : linkType, linkedEntityId: linkType === "none" ? null : (linkId.trim() || null), note: note.trim() || null, targetMinutes: selectedMinutes })}
                    disabled={start.isPending || (linkType !== "none" && !linkId.trim()) || effectiveLinkValidation.status === "invalid" || effectiveLinkValidation.status === "checking"}
                  >
                    <Play className="size-4" /> Start session
                  </Button>
                </div>
              )}

              <div className={focusStyles.presetRow}>
                <span className={focusStyles.presetLabel}>Length</span>
                {LENGTH_PRESETS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    aria-pressed={lengthPreset === minutes}
                    disabled={Boolean(active)}
                    className={cn(focusStyles.presetPill, lengthPreset === minutes && focusStyles.presetPillSelected)}
                    onClick={() => setLengthPreset(minutes)}
                  >
                    {minutes}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={lengthPreset === "custom"}
                  disabled={Boolean(active)}
                  className={cn(focusStyles.presetPill, lengthPreset === "custom" && focusStyles.presetPillSelected)}
                  onClick={() => setLengthPreset("custom")}
                >
                  Custom
                </button>
                {lengthPreset === "custom" ? (
                  <input
                    aria-label="Custom session length in minutes"
                    className={focusStyles.customInput}
                    inputMode="numeric"
                    value={customMinutes}
                    onChange={(event) => setCustomMinutes(event.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                  />
                ) : null}
              </div>
            </div>

            <CardContent className="space-y-3 pt-5">
              <div className="space-y-1.5">
                <Label htmlFor="focus-session-name">Session name (optional)</Label>
                <Input
                  id="focus-session-name"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={linkedHabitName || effectiveLinkValidation.resolvedLabel || "e.g. Deep work, Read chapter 4, Draft proposal"}
                  maxLength={120}
                  disabled={Boolean(active)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="focus-note">Session note (optional)</Label>
                <Input id="focus-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you work on?" maxLength={2000} />
              </div>
              <p className="text-xs text-muted-foreground">Completing a session does not auto-complete linked tasks or goals. Timer habits are logged when the session reaches their target.</p>
            </CardContent>
          </Card>

          {/* Stats */}
          <div className={focusStyles.statsRow}>
            <div>
              <span className={styles.eyebrow}>Today</span>
              <p className={focusStyles.statValue}>{fmtSeconds(summary?.todaySeconds ?? 0)}</p>
              <p className={focusStyles.statSub}>{summary?.completedToday ?? 0} completed sessions</p>
            </div>
            <div>
              <span className={styles.eyebrow}>This week</span>
              <p className={focusStyles.statValue}>{fmtSeconds(summary?.weekSeconds ?? 0)}</p>
              <p className={focusStyles.statSub}>{summary?.completedThisWeek ?? 0} completed session{(summary?.completedThisWeek ?? 0) === 1 ? "" : "s"}</p>
            </div>
            <div>
              <span className={styles.eyebrow}>Active</span>
              <p className={focusStyles.statValue}>{active ? fmtClock(activeElapsed) : "—"}</p>
              <p className={focusStyles.statSub}>{active ? `${active.kind} · ${active.status}` : "No active session"}</p>
            </div>
          </div>

          {/* History */}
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
                <div>
                  {sessions.map((s) => {
                    const pillar = pillarOfSession(s);
                    const tint = pillar ? PILLAR_TINTS[pillar] : null;
                    const statusStyle =
                      s.status === "completed"
                        ? { backgroundColor: "#dceadf", color: "#1f4f37" }
                        : s.status === "paused"
                          ? { backgroundColor: "#f6ecd2", color: "#7a5510" }
                          : s.status === "running"
                            ? { backgroundColor: "#dfe6f5", color: "#263f78" }
                            : { backgroundColor: "var(--muted)", color: "var(--muted-foreground)" };
                    return (
                      <div key={s.id} className={focusStyles.histRow}>
                        <span className="flex min-w-0 items-start gap-2.5">
                          <span className={focusStyles.histDot} style={{ backgroundColor: tint?.dot ?? "var(--ws-control-outline)" }} aria-hidden="true" />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{s.label || (s.kind === "break" ? "Break" : "Focus")}</span>
                              <span className={focusStyles.statusPill} style={statusStyle}>{s.status}</span>
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {new Date(s.startedAt).toLocaleString()}{s.endedAt ? ` → ${new Date(s.endedAt).toLocaleString()}` : ""}
                              {s.linkedEntityType && s.linkedEntityId ? (
                                <> · {s.linkedEntityType === "task" ? (
                                  <Link className="underline underline-offset-2" href={`/app/tasks/${s.linkedEntityId}`}>task</Link>
                                ) : s.linkedEntityType === "goal" ? (
                                  <Link className="underline underline-offset-2" href={`/app/goals/${s.linkedEntityId}`}>goal</Link>
                                ) : (
                                  <Link className="underline underline-offset-2" href={`/app/habits/${s.linkedEntityId}`}>
                                    {habitById.get(s.linkedEntityId)?.name ?? "habit"}
                                  </Link>
                                )}</>
                              ) : null}
                            </span>
                          </span>
                        </span>
                        <span className="flex flex-col items-end gap-1">
                          <span className={focusStyles.histDuration}>{fmtSeconds(elapsedFocusSeconds(s, now))}</span>
                          {s.status === "paused" ? (
                            <button type="button" className={focusStyles.histAction} disabled={action.isPending} onClick={() => action.mutate({ id: s.id, action: "resume" })}>
                              Resume
                            </button>
                          ) : s.status === "completed" || s.status === "cancelled" ? (
                            <button
                              type="button"
                              className={focusStyles.histAction}
                              disabled={start.isPending}
                              onClick={() => startSession({ kind: s.kind, label: s.label, linkedEntityType: s.linkedEntityType, linkedEntityId: s.linkedEntityId, note: s.note, targetMinutes: s.targetMinutes })}
                            >
                              Repeat
                            </button>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Rail */}
        <div className={focusStyles.railCol}>
          {active?.status === "paused" ? (
            <section className={cn(focusStyles.railCard, focusStyles.suggestionCard)} aria-label="Suggestion">
              <p className={focusStyles.railEyebrow}>Suggestion</p>
              <h2 className={focusStyles.railTitle}>Finish what you started.</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {active.label || "Your session"} is paused at {fmtSeconds(activeElapsed)}. Resume to work toward its target
                {active.linkedEntityType === "habit" ? " and log today's check-in." : "."}
              </p>
              <Button className="mt-3 rounded-full" onClick={() => action.mutate({ id: active.id, action: "resume" })} disabled={action.isPending}>
                <Play className="size-4" /> Resume
              </Button>
            </section>
          ) : null}

          {breakTip && !active ? (
            <section className={cn(focusStyles.railCard, focusStyles.suggestionCard)} aria-label="Break suggestion">
              <p className={focusStyles.railEyebrow}>Break</p>
              <h2 className={focusStyles.railTitle}>Take a short break.</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Five minutes away from the screen helps the next block land better.
              </p>
              <Button
                className="mt-3 rounded-full"
                onClick={() => { setBreakTip(false); startSession({ kind: "break", label: "Break", targetMinutes: 5 }); }}
                disabled={start.isPending}
              >
                <Play className="size-4" /> Start 5-minute break
              </Button>
            </section>
          ) : null}

          <section className={focusStyles.railCard} aria-label="Focus this week">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className={focusStyles.railTitle} style={{ marginTop: 0 }}>This week</h2>
                <p className="mt-1 text-xs text-muted-foreground">Last 7 days</p>
              </div>
              <p className="font-serif text-2xl font-medium tabular-nums">{fmtMinutesLabel(weekTotalSeconds)}</p>
            </div>
            <div className={focusStyles.chartWrap}>
              <div
                className={focusStyles.goalLine}
                style={{ bottom: `${Math.round((goalSeconds / chartMax) * 100)}%` }}
                aria-hidden="true"
              >
                <span className={focusStyles.goalLineLabel}>Goal {settings.dailyGoalMinutes}m</span>
              </div>
              <div className={focusStyles.chartBars}>
                {weekBuckets.map((bucket) => (
                  <div key={bucket.date} className={focusStyles.chartBarCol}>
                    {bucket.seconds > 0 ? (
                      <span className={focusStyles.chartValue} aria-hidden="true">{fmtMinutesLabel(bucket.seconds)}</span>
                    ) : null}
                    {bucket.seconds > 0 ? (
                      <div
                        className={focusStyles.chartBar}
                        style={{ height: `${Math.max(6, Math.round((bucket.seconds / chartMax) * 100))}%` }}
                        aria-hidden="true"
                      />
                    ) : (
                      <div className={focusStyles.chartBarZero} aria-hidden="true" />
                    )}
                  </div>
                ))}
              </div>
              <div className={focusStyles.chartDays} aria-hidden="true">
                {weekBuckets.map((bucket) => (
                  <span
                    key={bucket.date}
                    className={cn(focusStyles.chartDay, bucket.date === todayLocal && focusStyles.chartDayToday)}
                  >
                    {"SMTWTFS"[new Date(`${bucket.date}T12:00:00Z`).getUTCDay()]}
                  </span>
                ))}
              </div>
              <p className="sr-only">
                {weekBuckets.map((b) => `${b.date}: ${fmtSeconds(b.seconds)}`).join(". ")}
              </p>
            </div>
          </section>

          <section className={focusStyles.railCard} aria-label="Session settings">
            <div className="flex items-center justify-between gap-3">
              <h2 className={focusStyles.railTitle} style={{ marginTop: 0 }}>Session settings</h2>
              <span className={focusStyles.statusPill} style={{ backgroundColor: "#f6ecd2", color: "#7a5510" }}>New</span>
            </div>
            <div className={focusStyles.settingRow}>
              <div>
                <p className="text-sm font-medium">Daily goal</p>
                <p className="text-xs text-muted-foreground">Minutes of focus per day</p>
              </div>
              <input
                aria-label="Daily focus goal in minutes"
                className={focusStyles.goalInput}
                inputMode="numeric"
                value={settings.dailyGoalMinutes}
                onChange={(event) => {
                  const value = Math.min(480, Math.max(0, Number.parseInt(event.target.value.replace(/[^0-9]/g, "") || "0", 10)));
                  updateSettings({ dailyGoalMinutes: value });
                }}
              />
            </div>
            <div className={focusStyles.settingRow}>
              <div>
                <p className="text-sm font-medium">Short breaks</p>
                <p className="text-xs text-muted-foreground">5 min after each session</p>
              </div>
              <Switch aria-label="Short breaks" checked={settings.shortBreaks} onCheckedChange={(v) => updateSettings({ shortBreaks: v })} />
            </div>
            <div className={focusStyles.settingRow}>
              <div>
                <p className="text-sm font-medium">Ambient sound</p>
                <p className="text-xs text-muted-foreground">Soft rain or silence</p>
              </div>
              <Switch aria-label="Ambient sound" checked={settings.ambientSound} onCheckedChange={(v) => updateSettings({ ambientSound: v })} />
            </div>
            <div className={focusStyles.settingRow}>
              <div>
                <p className="text-sm font-medium">Quiet mode</p>
                <p className="text-xs text-muted-foreground">Pause nudges while focusing</p>
              </div>
              <Switch aria-label="Quiet mode" checked={settings.quietMode} onCheckedChange={(v) => updateSettings({ quietMode: v })} />
            </div>
            <p className="pt-2 text-xs text-muted-foreground">Settings are saved on this device.</p>
          </section>
        </div>
      </div>
    </div>
  );

  function linkValidityNote(
    type: "none" | "task" | "habit" | "goal",
    validation: { status: "idle" | "checking" | "valid" | "invalid"; message?: string; resolvedLabel?: string },
  ) {
    if (type === "none" || !linkId.trim()) return null;
    return (
      <div className="mt-2 text-xs">
        {validation.status === "checking" ? <p className="text-muted-foreground">Checking linked {type}…</p> : null}
        {validation.status === "valid" ? <p className="text-muted-foreground">Linked {type}{validation.resolvedLabel ? `: ${validation.resolvedLabel}` : ""} found.</p> : null}
        {validation.status === "invalid" ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <p className="text-destructive">{validation.message ?? "Linked record is not accessible."}</p>
            <div className="mt-2 flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => { setLinkType("none"); setLinkId(""); setHandoffIntent(null); setLinkValidation({ status: "idle" }); }}>Remove link</Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }
}
