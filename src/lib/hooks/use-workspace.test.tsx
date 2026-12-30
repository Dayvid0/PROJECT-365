// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HabitLog, HabitLogEdit, UpsertLogResult } from "@/domain/types";
import { workspaceKeys } from "@/lib/query/query-keys";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import { useLogs, useUpsertLogs } from "./use-workspace";

const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, apiFetch: api.apiFetch };
});
vi.mock("sonner", () => ({ toast }));

const userId = "hook-user";
const month = "2026-12";
const date = "2026-12-05";
const existing: HabitLog = {
  habitId: "walk",
  date,
  occurrence: 1,
  status: 0,
  updatedAt: `${date}T08:00:00.000Z`,
  version: 1,
};

function resultFor(log: HabitLog, outcome: UpsertLogResult["outcome"] = "applied"): UpsertLogResult {
  return {
    key: `${log.date}_${log.habitId}_${log.occurrence ?? 1}`,
    habitId: log.habitId,
    date: log.date,
    occurrence: log.occurrence ?? 1,
    outcome,
    log,
  };
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function setup() {
  useWorkspaceUIStore.getState().setWorkspace(userId);
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, retry: false },
      mutations: { retry: false },
    },
  });
}

afterEach(() => {
  api.apiFetch.mockReset();
  toast.success.mockReset();
  toast.info.mockReset();
  toast.error.mockReset();
  useWorkspaceUIStore.getState().clearPending(userId, true);
});

describe("useUpsertLogs cache reconciliation", () => {
  it("updates the logs cache from the PUT results without refetching the month", async () => {
    const client = setup();
    const confirmed: HabitLog = {
      ...existing,
      status: 1,
      note: "Saved",
      updatedAt: `${date}T09:00:00.000Z`,
      version: 2,
    };
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [existing] });
    api.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/workspace/logs?month=")) return { logs: [confirmed] };
      if (path === "/api/workspace/logs" && init?.method === "PUT") {
        return { saved: 1, results: [resultFor(confirmed)] };
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => ({
      logs: useLogs(userId, month),
      upsert: useUpsertLogs(userId),
    }), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.logs.isLoading).toBe(false));
    api.apiFetch.mockClear();
    invalidateSpy.mockClear();

    const edit: HabitLogEdit = {
      habitId: existing.habitId,
      date,
      occurrence: 1,
      updatedAt: confirmed.updatedAt,
      status: 1,
      note: "Saved",
      baseVersion: 1,
    };
    await act(async () => {
      await result.current.upsert.mutateAsync({
        month,
        updates: [{ edit, log: { ...existing, ...edit } }],
      });
    });

    expect(api.apiFetch).toHaveBeenCalledTimes(1);
    expect((api.apiFetch.mock.calls[0]?.[1] as RequestInit | undefined)?.method).toBe("PUT");
    await waitFor(() => expect(result.current.logs.logs).toEqual([
      expect.objectContaining({ status: 1, note: "Saved", version: 2 }),
    ]));
    expect(client.getQueryState(workspaceKeys.logs(userId, month))?.isInvalidated).toBe(false);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) =>
      (call[0] as { queryKey?: unknown } | undefined)?.queryKey
    );
    expect(invalidatedKeys).not.toContainEqual(workspaceKeys.logs(userId, month));
  });

  it("posts confirmed rows to the service worker offline logs cache", async () => {
    const client = setup();
    const confirmed: HabitLog = {
      ...existing,
      status: 1,
      version: 2,
      updatedAt: `${date}T09:30:00.000Z`,
    };
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [existing] });
    api.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/workspace/logs" && init?.method === "PUT") {
        return { saved: 1, results: [resultFor(confirmed)] };
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    const postMessage = vi.fn();
    const descriptor = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { controller: { postMessage }, getRegistration: vi.fn() },
    });
    try {
      const { result } = renderHook(() => useUpsertLogs(userId), { wrapper: wrapperFor(client) });
      const edit: HabitLogEdit = {
        habitId: existing.habitId, date, occurrence: 1, updatedAt: confirmed.updatedAt, status: 1, baseVersion: 1,
      };
      await act(async () => {
        await result.current.mutateAsync({
          month,
          updates: [{ edit, log: { ...existing, ...edit } }],
        });
      });
      await waitFor(() => expect(postMessage).toHaveBeenCalledWith({
        type: "DAYMARK_UPDATE_LOGS",
        userId,
        month,
        logs: [confirmed],
      }));
    } finally {
      if (descriptor) Object.defineProperty(navigator, "serviceWorker", descriptor);
      else delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    }
  });

  it("uses the server-confirmed version for a follow-up edit", async () => {
    const client = setup();
    const applied: HabitLog = { ...existing, status: 1, version: 2, updatedAt: `${date}T09:00:00.000Z` };
    const next: HabitLog = { ...applied, status: 0, version: 3, updatedAt: `${date}T09:05:00.000Z` };
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [existing] });
    let putBody: HabitLogEdit[] = [];
    api.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/workspace/logs" && init?.method === "PUT") {
        putBody = JSON.parse(String(init.body)) as HabitLogEdit[];
        return { saved: 1, results: [resultFor(next)] };
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    const { result } = renderHook(() => useUpsertLogs(userId), { wrapper: wrapperFor(client) });

    const firstEdit: HabitLogEdit = {
      habitId: existing.habitId, date, occurrence: 1, updatedAt: applied.updatedAt, status: 1, baseVersion: 1,
    };
    await act(async () => {
      await result.current.mutateAsync({ month, updates: [{ edit: firstEdit, log: { ...applied } }] });
    });
    expect(client.getQueryData<{ logs: HabitLog[] }>(workspaceKeys.logs(userId, month))?.logs[0]?.version).toBe(3);

    // The second edit omits baseVersion; withBaseVersions should supply the cached server version.
    const secondEdit: HabitLogEdit = {
      habitId: existing.habitId, date, occurrence: 1, updatedAt: next.updatedAt, status: 0,
    };
    await act(async () => {
      await result.current.mutateAsync({ month, updates: [{ edit: secondEdit, log: { ...next } }] });
    });
    expect(putBody[0]?.baseVersion).toBe(3);
  });

  it("replaces the optimistic row with the server stale row and reports it", async () => {
    const client = setup();
    const serverRow: HabitLog = {
      ...existing,
      status: 1,
      note: "Other device",
      version: 2,
      updatedAt: `${date}T10:00:00.000Z`,
    };
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [existing] });
    api.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/workspace/logs" && init?.method === "PUT") {
        return { saved: 1, results: [resultFor(serverRow, "stale")] };
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    const { result } = renderHook(() => useUpsertLogs(userId), { wrapper: wrapperFor(client) });

    const edit: HabitLogEdit = {
      habitId: existing.habitId, date, occurrence: 1, updatedAt: serverRow.updatedAt,
      status: 0, note: "Mine", baseVersion: 1,
    };
    await act(async () => {
      await result.current.mutateAsync({
        month,
        updates: [{ edit, log: { ...existing, ...edit } }],
      });
    });

    expect(client.getQueryData<{ logs: HabitLog[] }>(workspaceKeys.logs(userId, month))?.logs).toEqual([
      expect.objectContaining({ status: 1, note: "Other device", version: 2 }),
    ]);
    expect(toast.info).toHaveBeenCalledWith("Updated from another device");
  });

  it("falls back to a logs read when PUT results are absent", async () => {
    const client = setup();
    const refreshed: HabitLog = { ...existing, status: 1, version: 2, updatedAt: `${date}T11:00:00.000Z` };
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [existing] });
    let logsReads = 0;
    api.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/workspace/logs?month=")) {
        logsReads += 1;
        return { logs: [refreshed] };
      }
      if (path === "/api/workspace/logs" && init?.method === "PUT") {
        return { saved: 1 };
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    const { result } = renderHook(() => useLogs(userId, month), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const { result: upsert } = renderHook(() => useUpsertLogs(userId), { wrapper: wrapperFor(client) });

    const edit: HabitLogEdit = {
      habitId: existing.habitId, date, occurrence: 1, updatedAt: refreshed.updatedAt, status: 1,
    };
    await act(async () => {
      await upsert.current.mutateAsync({
        month,
        updates: [{ edit, log: { ...existing, ...edit } }],
      });
    });

    await waitFor(() => expect(logsReads).toBe(1));
    expect(result.current.logs).toEqual([expect.objectContaining({ status: 1, version: 2 })]);
  });
});
