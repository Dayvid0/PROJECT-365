"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { toMonthString } from "@/domain/calculations";
import { currentFinanceMonth } from "@/domain/finance/calculations";
import { addDays, localDateForInstant, startOfWeekDate } from "@/domain/schedule";
import { useBootstrap } from "@/lib/hooks/use-workspace";
import { WORKSPACE_RESET_KEY } from "@/lib/workspace-device";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";

/** Ask the worker to save this document and the default reads for this view. */
export function WorkspaceOfflineBridge() {
  const userId = useWorkspaceUserId();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data } = useBootstrap(userId);
  const timezone = data?.user.timezone;

  useEffect(() => {
    let resetAt: string | null = null;
    try { resetAt = localStorage.getItem(WORKSPACE_RESET_KEY); } catch { /* No storage access. */ }
    const leave = () => {
      useWorkspaceUIStore.getState().clearPending(userId, true);
      queryClient.clear();
      window.location.replace(navigator.onLine ? "/login" : "/offline");
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === WORKSPACE_RESET_KEY) leave();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      try { if (localStorage.getItem(WORKSPACE_RESET_KEY) !== resetAt) leave(); } catch { /* No storage access. */ }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [queryClient, userId]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const workers = navigator.serviceWorker;
    let mounted = true;
    const sync = async () => {
      const worker = workers.controller ?? (await workers.ready).active;
      if (!mounted || useWorkspaceUIStore.getState().userId !== userId || !worker) return;
      const reads = new Set(["/api/workspace/bootstrap"]);
      if (pathname === "/app/today") {
        const date = localDateForInstant(new Date(), timezone ?? "UTC", 0);
        const weekStart = startOfWeekDate(date, data?.user.weekStartsOn ?? 1);
        const weekEnd = addDays(weekStart, 6);
        for (const day of [weekStart, weekEnd]) reads.add(`/api/workspace/logs?month=${day.slice(0, 7)}`);
      } else if (pathname === "/app/grid") {
        reads.add(`/api/workspace/logs?month=${localDateForInstant(new Date(), timezone ?? "UTC", 0).slice(0, 7)}`);
      } else if (pathname === "/app") {
        reads.add(`/api/workspace/snapshots/${toMonthString(new Date())}`);
      } else if (pathname === "/app/analytics" || pathname.startsWith("/app/habits/")) {
        reads.add("/api/workspace/analytics?months=12");
      } else if (pathname.startsWith("/app/finance")) {
        reads.add(`/api/workspace/finance/bootstrap?period=monthly&month=${currentFinanceMonth()}`);
      }
      worker.postMessage({ type: "DAYMARK_PREPARE_WORKSPACE", userId, pathname, reads: [...reads] });
    };
    // Wait for the provider's workspace-binding effect before sending the first message.
    const requestSync = () => { void Promise.resolve().then(sync).catch(() => undefined); };
    requestSync();
    workers.addEventListener("controllerchange", requestSync);
    window.addEventListener("online", requestSync);
    return () => {
      mounted = false;
      workers.removeEventListener("controllerchange", requestSync);
      window.removeEventListener("online", requestSync);
    };
  }, [data?.user.weekStartsOn, pathname, timezone, userId]);

  return null;
}
