"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useWorkspaceNavigation } from "@/components/providers/workspace-navigation";
import { usePushNotifications } from "@/lib/hooks/use-push";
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
 * Turns the shared reminder-center status into one toast per due window,
 * including a new window after a snooze, and asks the server to deliver the same
 * nudge as an OS push. Mounted by AppShell so it works on every workspace page.
 */
export function DueNudgeToaster() {
  const router = useRouter();
  const navigation = useWorkspaceNavigation();
  const { statuses, profile, isLoading } = useReminderCenter();
  const userId = profile.user?.id;
  const push = usePushNotifications(userId ?? "");
  const seenRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!seenRef.current) seenRef.current = loadSeen();
    if (isLoading || !profile.enabled || !profile.date || !userId) return;

    const seen = seenRef.current;
    let changed = false;
    for (const status of statuses) {
      if (status.state !== "due") continue;
      const key = `${userId}:${profile.date}:${status.id}:${status.time}:${status.resumedAt ?? "scheduled"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      changed = true;
      push.send.mutate(status.habitId);
      toast(`In-app nudge: ${status.habitName} is due now`, {
        description: `${status.resumedAt === undefined ? `Scheduled for ${status.time}.` : "Snooze ended."} This appeared because Daymark is open.`,
        action: { label: "Go to Today", onClick: () => {
          const proceed = () => router.push("/app/today");
          if (!navigation?.intercept(proceed)) proceed();
        } },
      });
    }
    if (changed) saveSeen(seen);
  }, [isLoading, navigation, profile.date, profile.enabled, push.send, router, statuses, userId]);

  return null;
}
