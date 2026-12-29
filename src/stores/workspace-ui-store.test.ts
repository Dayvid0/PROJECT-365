// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { useWorkspaceUIStore, WORKSPACE_QUEUE_KEY } from "./workspace-ui-store";
import type { HabitLog, HabitLogEdit } from "@/domain/types";

const USER_A = "queue-user-a";
const USER_B = "queue-user-b";

function editFor(userDate: string): { edit: HabitLogEdit; log: HabitLog } {
  const edit: HabitLogEdit = {
    habitId: "habit-1", date: userDate, occurrence: 1,
    updatedAt: "2026-12-08T10:00:00.000Z", status: 1,
  };
  const log: HabitLog = { ...edit, status: 1 };
  return { edit, log };
}

beforeEach(() => {
  localStorage.clear();
  useWorkspaceUIStore.setState({
    userId: null, pendingLogs: [], flushPaused: false, isOnline: true, journalFocusMode: false,
  });
});

describe("offline queue account isolation (regression for audit section P3)", () => {
  it("switching workspace discards another user's queued check-ins", () => {
    const store = useWorkspaceUIStore.getState();
    store.setWorkspace(USER_A);
    expect(store.enqueueLogs(USER_A, [editFor("2026-12-08")])).toBe(true);
    expect(localStorage.getItem(WORKSPACE_QUEUE_KEY)).toContain(USER_A);

    store.setWorkspace(USER_B);
    const after = useWorkspaceUIStore.getState();
    expect(after.pendingLogs).toHaveLength(0);
    expect(localStorage.getItem(WORKSPACE_QUEUE_KEY)).toBeNull();
  });

  it("refuses to enqueue under a different user than the active workspace", () => {
    const store = useWorkspaceUIStore.getState();
    store.setWorkspace(USER_B);
    expect(store.enqueueLogs(USER_A, [editFor("2026-12-08")])).toBe(false);
    expect(localStorage.getItem(WORKSPACE_QUEUE_KEY)).toBeNull();
  });

  it("sign-out discard clears the queue and deactivates the workspace", () => {
    const store = useWorkspaceUIStore.getState();
    store.setWorkspace(USER_A);
    expect(store.enqueueLogs(USER_A, [editFor("2026-12-08")])).toBe(true);
    store.clearPending(USER_A, true);
    const after = useWorkspaceUIStore.getState();
    expect(after.userId).toBeNull();
    expect(after.pendingLogs).toHaveLength(0);
    expect(localStorage.getItem(WORKSPACE_QUEUE_KEY)).toBeNull();
  });

  it("same-user queue survives a workspace rebind (re-login flush path)", () => {
    const store = useWorkspaceUIStore.getState();
    store.setWorkspace(USER_A);
    expect(store.enqueueLogs(USER_A, [editFor("2026-12-08")])).toBe(true);
    store.setWorkspace(USER_A);
    expect(useWorkspaceUIStore.getState().pendingLogs).toHaveLength(1);
  });

  it("journal focus mode resets on workspace switch and sign-out deactivation", () => {
    const store = useWorkspaceUIStore.getState();
    store.setWorkspace(USER_A);
    store.setJournalFocusMode(true);
    expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
    store.setWorkspace(USER_B);
    expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);

    store.setJournalFocusMode(true);
    store.clearPending(USER_B, true);
    expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
  });
});
