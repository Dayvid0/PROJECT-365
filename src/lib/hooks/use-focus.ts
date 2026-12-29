"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { FocusSession, FocusSummary } from "@/domain/focus";
import { apiFetch, errorMessage } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export function useFocus(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.focus(userId),
    queryFn: () => apiFetch<{ sessions: FocusSession[]; active: FocusSession | null; summary: FocusSummary }>("/api/workspace/focus", scopedRequest(userId)),
    networkMode: "always",
    refetchInterval: 30000,
  });
}

export function useStartFocus(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind?: "focus" | "break"; label?: string | null; linkedEntityType?: "task" | "habit" | "goal" | null; linkedEntityId?: string | null; note?: string | null; targetMinutes?: number | null }) =>
      apiFetch<{ session: FocusSession }>("/api/workspace/focus", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.focus(userId) }); toast.success("Focus session started"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useFocusAction(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: "pause" | "resume" | "complete" | "cancel"; note?: string | null }) =>
      apiFetch<{ session: FocusSession }>(`/api/workspace/focus/${encodeURIComponent(id)}/action`, { method: "POST", body: JSON.stringify({ action, note }) }),
    onSuccess: async (_session, variables) => {
      // Completing a session can log a linked habit check-in server-side, so
      // refresh workspace logs/derived queries as well as Focus itself.
      await qc.invalidateQueries({
        queryKey: variables.action === "complete" ? workspaceKeys.userRoot(userId) : workspaceKeys.focus(userId),
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
