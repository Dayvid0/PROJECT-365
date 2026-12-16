"use client";

import { useEffect, useState } from "react";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { toast } from "sonner";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { dedupeLogs } from "@/domain/calculations";
import { errorMessage } from "@/lib/api";
import { writeCheckIns, type LogsResponse } from "@/lib/hooks/use-workspace";
import { getBrowserQueryClient } from "@/lib/query/query-client";
import { workspaceKeys } from "@/lib/query/query-keys";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";

function ConnectivityBridge() {
  const queryClient = useQueryClient();
  const userId = useWorkspaceUserId();

  useEffect(() => {
    const store = useWorkspaceUIStore;
    const syncOnline = () => store.getState().setIsOnline(navigator.onLine);
    let flushing = false;
    let disposed = false;

    const flushPending = async () => {
      const canFlush = () => {
        const state = store.getState();
        return !disposed && state.userId === userId && !state.flushPaused && state.pendingLogs.length > 0 && navigator.onLine;
      };
      if (flushing || !canFlush()) return;
      flushing = true;
      let saved = 0;
      try {
        while (canFlush()) {
          const pending = store.getState().pendingLogs.slice(0, 50);
          const { results } = await writeCheckIns(userId, pending.map(({ edit, log }) => {
            const base = edit ?? log;
            const baseVersion = edit?.baseVersion ?? log.version;
            return baseVersion !== undefined ? { ...base, baseVersion } : base;
          }));
          if (disposed || store.getState().userId !== userId) break;
          const staleResults = (results ?? []).filter((result) => result.outcome === "stale" && result.log);
          for (const stale of staleResults) {
            if (!stale.log) continue;
            const month = stale.date.slice(0, 7);
            queryClient.setQueryData<LogsResponse>(workspaceKeys.logs(userId, month), (current) => {
              const logs = (current?.logs ?? []).map((existing) =>
                existing.habitId === stale.habitId && existing.date === stale.date && (existing.occurrence ?? 1) === stale.occurrence
                  ? stale.log!
                  : existing
              );
              return { logs: dedupeLogs(logs, userId) };
            });
          }
          if (staleResults.length && !disposed) {
            toast.info("Updated from another device");
          }
          store.getState().removeLogs(userId, pending);
          saved += results ? pending.length - staleResults.length : pending.length;
          if (store.getState().pendingLogs[0]?.revision === pending[0]?.revision) break;
        }
      } catch (error) {
        if (!disposed && navigator.onLine && store.getState().userId === userId) {
          toast.error("Check-ins are still waiting to sync", { description: errorMessage(error) });
        }
      } finally {
        if (saved && !disposed && store.getState().userId === userId) {
          void queryClient.invalidateQueries({ queryKey: workspaceKeys.userRoot(userId) });
          toast.success(`${saved} offline check-in${saved === 1 ? "" : "s"} synced`);
        }
        flushing = false;
      }
    };

    const onOnline = () => {
      syncOnline();
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.userRoot(userId) });
      void flushPending();
    };
    const onOffline = () => syncOnline();

    store.getState().setWorkspace(userId);
    syncOnline();
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.pendingLogs !== previous.pendingLogs || state.flushPaused !== previous.flushPaused) void flushPending();
    });
    void flushPending();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", flushPending);

    return () => {
      disposed = true;
      unsubscribe();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", flushPending);
    };
  }, [queryClient, userId]);

  return null;
}

/** React Query client, offline status tracking, and best-effort queue flush. */
export function WorkspaceQueryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [queryClient] = useState(() => getBrowserQueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <ConnectivityBridge />
      {children}
      {process.env.NODE_ENV === "development" ? (
        <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-right" />
      ) : null}
    </QueryClientProvider>
  );
}

export { workspaceKeys };
