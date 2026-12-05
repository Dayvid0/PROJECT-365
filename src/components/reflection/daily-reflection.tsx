"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import styles from "./daily-reflection.module.css";
import { format } from "date-fns";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useDailyReflection, useUpsertDailyReflection } from "@/lib/hooks/use-daily-reflection";
import { useUpdatePreferences } from "@/lib/hooks/use-workspace";

export interface ReflectionItem {
  id: string;
  kind: "prompt" | "quote";
  title: string;
  text: string;
  author: string | null;
  work: string | null;
  citation: string | null;
  sourceUrl: string | null;
  license: string | null;
  status: "original" | "verified";
  updatedAt: string;
}

const REFLECTION_COLLECTION: ReflectionItem[] = [
  {
    id: "orig-1",
    kind: "prompt",
    title: "The smallest real step",
    text: "What is one small step that would feel meaningful today? Write it down before the day gets loud.",
    author: null,
    work: null,
    citation: null,
    sourceUrl: null,
    license: "Daymark original reflection",
    status: "original",
    updatedAt: "2026-12-01",
  },
  {
    id: "orig-2",
    kind: "prompt",
    title: "Permission to be human",
    text: "Which task on your list can wait without becoming a verdict on your effort?",
    author: null,
    work: null,
    citation: null,
    sourceUrl: null,
    license: "Daymark original reflection",
    status: "original",
    updatedAt: "2026-12-02",
  },
  {
    id: "orig-3",
    kind: "prompt",
    title: "Evidence of care",
    text: "Name one thing you did this week that your future self will thank you for.",
    author: null,
    work: null,
    citation: null,
    sourceUrl: null,
    license: "Daymark original reflection",
    status: "original",
    updatedAt: "2026-12-03",
  },
  {
    id: "quote-1",
    kind: "quote",
    title: "On steady effort",
    text: "He says the best way out is always through.",
    author: "Robert Frost",
    work: "A Servant to Servants",
    citation: "North of Boston (London: David Nutt, 1914)",
    sourceUrl: "https://en.wikisource.org/wiki/North_of_Boston/A_Servant_to_Servants",
    license: "Public domain",
    status: "verified",
    updatedAt: "2026-12-04",
  },
  {
    id: "quote-2",
    kind: "quote",
    title: "On choosing a path",
    text: "I took the one less travelled by, and that has made all the difference.",
    author: "Robert Frost",
    work: "The Road Not Taken",
    citation: "Mountain Interval (New York: Henry Holt, 1916)",
    sourceUrl: "https://en.wikisource.org/wiki/Mountain_Interval/The_Road_Not_Taken",
    license: "Public domain",
    status: "verified",
    updatedAt: "2026-12-05",
  },
];

const STORAGE_PREFIX = "daymark:daily-reflection";
const ENABLED_KEY = "daymark:daily-reflection:enabled";

// Stable no-op subscription for mount detection: server and hydration render
// false, then the client renders true, so locally saved state never causes a
// hydration mismatch.
const subscribeNoop = () => () => {};

type Phase = "open" | "saved" | "closed";

interface DayReflectionState {
  phase: Phase;
  note: string | null;
}

function localDayKey(date: Date = new Date()): string {
  return format(date, "yyyy-MM-dd");
}

function hashKey(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 1_000_000;
  }
  return hash;
}

function pickReflection(dayKey: string): ReflectionItem {
  const index = hashKey(dayKey) % REFLECTION_COLLECTION.length;
  const candidate = REFLECTION_COLLECTION[index];
  if (candidate) {
    return candidate;
  }
  const fallback = REFLECTION_COLLECTION[0];
  if (!fallback) {
    throw new Error("Daily reflection collection is unavailable");
  }
  return fallback;
}

function readDayState(dayKey: string): DayReflectionState {
  const fallback: DayReflectionState = { phase: "open", note: null };
  if (typeof window === "undefined") {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}:${dayKey}`);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<DayReflectionState> | null;
    const phase: Phase = parsed?.phase === "saved" || parsed?.phase === "open" ? parsed.phase : "closed";
    const note = typeof parsed?.note === "string" ? parsed.note : null;
    return { phase, note };
  } catch {
    return fallback;
  }
}

/**
 * Persists the day's phase so a refresh, route change, or second visit on the
 * same local calendar day does not re-open the reflection. This is the piece
 * that makes "first open per day" real rather than per-mount.
 */
function writeDayState(dayKey: string, state: DayReflectionState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}:${dayKey}`, JSON.stringify(state));
  } catch {
    // Storage may be unavailable (private mode); the in-memory state still works.
  }
}

export function DailyReflection() {
  const [dayKey, setDayKey] = useState(() => localDayKey());
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(ENABLED_KEY) !== "off";
    } catch {
      return true;
    }
  });
  const [dayStates, setDayStates] = useState<Record<string, DayReflectionState>>(() => {
    const key = localDayKey();
    // A fresh day starts open; a day already seen resumes its saved/closed phase.
    return { [key]: readDayState(key) };
  });

  const dayState = dayStates[dayKey] ?? { phase: "open", note: null };
  const phase = dayState.phase;
  const item = useMemo(() => pickReflection(dayKey), [dayKey]);
  const [reflectOpen, setReflectOpen] = useState(false);
  const [reflectNote, setReflectNote] = useState("");
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const userId = useWorkspaceUserId();
  const reflectionQuery = useDailyReflection(userId, dayKey);
  const upsertReflection = useUpsertDailyReflection(userId, dayKey);
  const updatePreferences = useUpdatePreferences(userId);

  useEffect(() => {
    const reflection = reflectionQuery.data?.reflection;
    if (!reflection) return;
    // Hydrate local day state from the server record when available.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional one-way sync from fetched server state
    setDayStates((current) => {
      const existing = current[dayKey];
      if (existing?.phase === reflection.phase && (existing?.note ?? null) === (reflection.note ?? null)) return current;
      return { ...current, [dayKey]: { phase: reflection.phase, note: reflection.note } };
    });
  }, [dayKey, reflectionQuery.data?.reflection]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = localDayKey();
      setDayKey((current) => (current === nextKey ? current : nextKey));
      // Crossing midnight starts a fresh reflection for the new local day.
      setDayStates((current) =>
        current[nextKey] ? current : { ...current, [nextKey]: readDayState(nextKey) }
      );
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const updateToday = (next: DayReflectionState) => {
    setDayStates((current) => ({ ...current, [dayKey]: next }));
    writeDayState(dayKey, next);
    void upsertReflection.mutateAsync({
      date: dayKey,
      itemId: item.id,
      phase: next.phase,
      note: next.note ?? null,
    }).catch(() => undefined);
  };

  const continueToday = () => {
    updateToday({ phase: "closed", note: null });
  };

  const saveReflection = () => {
    const note = reflectNote.trim() || dayState.note || item.text;
    setReflectNote("");
    setReflectOpen(false);
    updateToday({ phase: "saved", note });
  };

  const reflectAgain = () => {
    const note = dayState.note ?? item.text;
    setReflectNote(note);
    setReflectOpen(true);
    updateToday({ phase: "open", note: dayState.note });
  };

  const handleEnabledChange = (next: boolean) => {
    setEnabled(next);
    try {
      window.localStorage.setItem(ENABLED_KEY, next ? "on" : "off");
    } catch {
      // Storage may be unavailable (private mode); keep the in-memory default.
    }
    void updatePreferences.mutateAsync({ dailyReflectionEnabled: next }).catch(() => undefined);
  };

  const displayText = phase === "saved" ? dayState.note ?? item.text : phase === "open" && reflectOpen ? reflectNote : item.text;

  if (!mounted) {
    return (
      <Card className={styles.card}>
        <CardContent className={styles.content}>
          <div className={styles.head}>
            <div className={styles.kicker}>
              <Sparkles className="size-3" aria-hidden="true" />
              Daily reflection
            </div>
            <p className={styles.meta}>Preparing today&apos;s reflection…</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!enabled) {
    return (
      <Card className={styles.card}>
        <CardContent className={styles.content}>
          <div className={styles.head}>
            <div className={styles.kicker}>
              <Sparkles className="size-3" aria-hidden="true" />
              Daily reflection
            </div>
            <p className={styles.text}>Daily reflection is turned off.</p>
            <p className={styles.meta}>Turn it back on to receive tomorrow&apos;s first-open reflection.</p>
          </div>
          <div className={styles.actions}>
            <Button size="sm" variant="outline" onClick={() => handleEnabledChange(true)}>
              Turn on
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (phase === "closed") {
    return (
      <Card className={styles.card}>
        <CardContent className={styles.content}>
          <div className={styles.head}>
            <div className={styles.kicker}>
              <Sparkles className="size-3" aria-hidden="true" />
              Daily reflection
            </div>
            <p className={styles.text}>Today&apos;s reflection is saved for later.</p>
            <p className={styles.meta}>You can review it again whenever you like.</p>
          </div>
          <div className={styles.actions}>
            <Button size="sm" variant="outline" onClick={reflectAgain}>
              Show it again
            </Button>
            <Button size="sm" variant="outline" onClick={continueToday}>
              Continue
            </Button>
            <Button size="sm" variant="ghost" onClick={() => handleEnabledChange(false)}>
              Turn off
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={styles.card}>
      <CardContent className={styles.content}>
        <div className={styles.head}>
          <div className={styles.kicker}>
            <Sparkles className="size-3" aria-hidden="true" />
            Daily reflection
          </div>
          <h2 className={styles.title}>{item.title}</h2>
          <p className={styles.text}>{displayText}</p>
          {item.kind === "quote" ? (
            <div className={styles.quoteBlock}>
              <p className={styles.meta}>
                {item.author}
                {item.work ? ` · ${item.work}` : ""}
                {item.citation ? ` · ${item.citation}` : ""}
              </p>
              <p className={styles.meta}>
                Source: {item.sourceUrl ?? "Public domain"} · {item.license}
                {item.status ? ` · ${item.status}` : ""}
              </p>
            </div>
          ) : null}
        </div>

        <div className={styles.actions}>
          {phase === "open" ? (
            <>
              <Button size="sm" onClick={saveReflection}>
                Save
              </Button>
              <Button size="sm" variant="outline" onClick={() => setReflectOpen((open) => !open)}>
                {reflectOpen ? "Close" : "Reflect"}
              </Button>
              <Button size="sm" variant="outline" onClick={continueToday}>
                Continue
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={reflectAgain}>
                Reflect
              </Button>
              <Button size="sm" variant="outline" onClick={continueToday}>
                Continue
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => handleEnabledChange(false)}>
            Turn off
          </Button>
        </div>

        {phase === "open" && reflectOpen ? (
          <div className={styles.reflectionForm}>
            <textarea
              className={styles.reflectionInput}
              value={reflectNote}
              onChange={(event) => setReflectNote(event.target.value)}
              placeholder="Write a private line for today…"
              rows={3}
            />
            <Button size="sm" onClick={saveReflection}>
              Save reflection
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
