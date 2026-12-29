// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workspaceKeys } from "@/lib/query/query-keys";
import { useFocusAction } from "./use-focus";

const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock("@/lib/api", () => ({
  apiFetch: api.apiFetch,
  errorMessage: (error: unknown) => String(error),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
  api.apiFetch.mockReset();
});

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("useFocusAction", () => {
  it("invalidates workspace logs when a focus session completes so the grid refreshes", async () => {
    const userId = "focus-hook-user";
    const month = "2026-12";
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [] });
    api.apiFetch.mockResolvedValue({ session: { id: "session-1", status: "completed" } });

    const { result } = renderHook(() => useFocusAction(userId), { wrapper: wrapperFor(client) });
    act(() => { result.current.mutate({ id: "session-1", action: "complete" }); });

    await waitFor(() => expect(client.getQueryState(workspaceKeys.logs(userId, month))?.isInvalidated).toBe(true));
  });

  it("leaves workspace logs cached for non-completing focus actions", async () => {
    const userId = "focus-hook-user";
    const month = "2026-12";
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(workspaceKeys.logs(userId, month), { logs: [] });
    api.apiFetch.mockResolvedValue({ session: { id: "session-1", status: "paused" } });

    const { result } = renderHook(() => useFocusAction(userId), { wrapper: wrapperFor(client) });
    act(() => { result.current.mutate({ id: "session-1", action: "pause" }); });

    await waitFor(() => expect(api.apiFetch).toHaveBeenCalled());
    expect(client.getQueryState(workspaceKeys.logs(userId, month))?.isInvalidated).toBe(false);
  });
});
