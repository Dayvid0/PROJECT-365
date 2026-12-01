"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useReminderCenter } from "@/lib/hooks/use-reminder-center";

const STORAGE_KEY = "daymark:in-app-nudge-toasts";
const memorySeen = new Set<string>();

function loadSeen(): Set<string> {
  const seen = new Set(memorySeen);
  if (typeof window === "undefined") return seen;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      for (const key of JSON.parse(raw) as string[]) seen.add(key);
    }
  } catch {
    // Private browsing or a stale key: fall back to in-memory de-duplication.
  }
  return seen;
}

function saveSeen(seen: Set<string>): void {
  for (const key of seen) memorySeen.add(key);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...seen]));
  } catch {
    // In-memory de-duplication still holds for this page session.
  }
}

/**
 * Turns the shared reminder-center status into one sonner toast per due
 * reminder per browser session. Mounted by AppShell so it works on every
 * workspace page; there is no Notification API, push, or VAPID involvement.
 */
export function DueNudgeToaster() {
  const router = useRouter();
  const { statuses, profile, isLoading } = useReminderCenter();
  const seenRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!seenRef.current) seenRef.current = loadSeen();
    if (isLoading || !profile.enabled || !profile.date) return;

    const seen = seenRef.current;
    const fresh = statuses.filter(
      (status) =>
        status.state === "due" && !seen.has(`${profile.date}:${status.id}`)
    );
    if (fresh.length === 0) return;

    for (const status of fresh) {
      seen.add(`${profile.date}:${status.id}`);
      toast(`In-app nudge: ${status.habitName} is due now`, {
        description: `Scheduled for ${status.time}. This appeared because Daymark is open.`,
        action: { label: "Go to Today", onClick: () => router.push("/app/today") },
      });
    }
    saveSeen(seen);
  }, [isLoading, profile.date, profile.enabled, router, statuses]);

  return null;
}
