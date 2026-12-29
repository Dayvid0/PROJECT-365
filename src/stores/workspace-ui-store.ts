"use client";

import { create } from "zustand";
import { logKey } from "@/domain/calculations";
import type { HabitLog, HabitLogEdit } from "@/domain/types";

export const WORKSPACE_QUEUE_KEY = "daymark-offline-check-ins-v2";

interface QueuedCheckIn {
  revision: string;
  log: HabitLog;
  edit?: HabitLogEdit; // Older queues stored just the log.
}

interface SavedQueue {
  userId: string;
  entries: QueuedCheckIn[];
}

interface WorkspaceUIState {
  isOnline: boolean;
  userId: string | null;
  pendingLogs: QueuedCheckIn[];
  flushPaused: boolean;
  /** Journal focus mode is shared by the composer, journal page and app shell. */
  journalFocusMode: boolean;
  setIsOnline: (isOnline: boolean) => void;
  setWorkspace: (userId: string) => void;
  setFlushPaused: (userId: string, paused: boolean) => void;
  setJournalFocusMode: (enabled: boolean) => void;
  toggleJournalFocusMode: () => void;
  enqueueLogs: (userId: string, updates: { edit: HabitLogEdit; log: HabitLog }[]) => boolean;
  removeLogs: (userId: string, saved: QueuedCheckIn[]) => void;
  clearPending: (userId: string, deactivate?: boolean) => void;
}

function storedQueue(): SavedQueue | null {
  try {
    const queue = JSON.parse(localStorage.getItem(WORKSPACE_QUEUE_KEY) ?? "null") as SavedQueue | null;
    return queue && typeof queue.userId === "string" && Array.isArray(queue.entries) ? queue : null;
  } catch {
    return null;
  }
}

function saveQueue(userId: string, entries: QueuedCheckIn[]): boolean {
  try {
    if (entries.length) localStorage.setItem(WORKSPACE_QUEUE_KEY, JSON.stringify({ userId, entries }));
    else localStorage.removeItem(WORKSPACE_QUEUE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** The device's pending queue belongs to just one explicitly identified workspace. */
export const useWorkspaceUIStore = create<WorkspaceUIState>()((set, get) => ({
  isOnline: true,
  userId: null,
  pendingLogs: [],
  flushPaused: false,
  journalFocusMode: false,
  setIsOnline: (isOnline) => set({ isOnline }),
  setWorkspace: (userId) => {
    const queue = storedQueue();
    try { localStorage.removeItem("project365-offline-v1"); } catch { /* No storage access. */ }
    if (queue && queue.userId !== userId) saveQueue(userId, []);
    set({ userId, pendingLogs: queue?.userId === userId ? queue.entries : [], flushPaused: false, journalFocusMode: false });
  },
  setFlushPaused: (userId, flushPaused) => {
    if (get().userId === userId) set({ flushPaused });
  },
  setJournalFocusMode: (journalFocusMode) => set({ journalFocusMode }),
  toggleJournalFocusMode: () => set((state) => ({ journalFocusMode: !state.journalFocusMode })),
  enqueueLogs: (userId, updates) => {
    if (get().userId !== userId || get().flushPaused) return false;
    const queue = storedQueue();
    if (queue && queue.userId !== userId) return false;
    const latest = new Map((queue?.entries ?? []).map((entry) => [logKey(entry.log, userId), entry]));
    for (const { edit, log } of updates) {
      const key = logKey(edit, userId);
      const previous = latest.get(key);
      latest.set(key, { revision: crypto.randomUUID(), log, edit: { ...(previous?.edit ?? previous?.log), ...edit } });
    }
    const pendingLogs = [...latest.values()];
    if (!saveQueue(userId, pendingLogs)) return false;
    set({ pendingLogs });
    return true;
  },
  removeLogs: (userId, saved) => {
    if (get().userId !== userId) return;
    const queue = storedQueue();
    if (queue?.userId !== userId) return;
    const revisions = new Set(saved.map(({ revision }) => revision));
    const pendingLogs = queue.entries.filter(({ revision }) => !revisions.has(revision));
    if (saveQueue(userId, pendingLogs)) set({ pendingLogs });
  },
  clearPending: (userId, deactivate = false) => {
    if (storedQueue()?.userId === userId) saveQueue(userId, []);
    if (get().userId === userId) set({ pendingLogs: [], ...(deactivate ? { userId: null, journalFocusMode: false } : {}) });
  },
}));

export function usePendingCheckIns(userId: string) {
  return useWorkspaceUIStore((state) => state.userId === userId ? state.pendingLogs : EMPTY);
}

const EMPTY: QueuedCheckIn[] = [];
