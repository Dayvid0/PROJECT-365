"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { DailyReflectionState } from "@/domain/types";
import type { DailyReflectionUpsertInput } from "@/domain/validation";
import { workspaceKeys } from "@/lib/query/query-keys";

export function useDailyReflection(userId: string, date: string) {
  return useQuery({
    queryKey: workspaceKeys.dailyReflection(userId, date),
    queryFn: () =>
      apiFetch<{ reflection: DailyReflectionState | null }>(
        `/api/workspace/daily-reflection?date=${encodeURIComponent(date)}`
      ),
    enabled: Boolean(userId && date),
    staleTime: 30_000,
  });
}

export function useDailyReflections(userId: string, limit = 30) {
  return useQuery({
    queryKey: workspaceKeys.dailyReflections(userId, limit),
    queryFn: () =>
      apiFetch<{ reflections: DailyReflectionState[] }>(
        `/api/workspace/daily-reflection?list=1&limit=${encodeURIComponent(String(limit))}`
      ),
    enabled: Boolean(userId),
    staleTime: 30_000,
  });
}

export function useUpsertDailyReflection(userId: string, date: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DailyReflectionUpsertInput) =>
      apiFetch<{ reflection: DailyReflectionState }>("/api/workspace/daily-reflection", {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(workspaceKeys.dailyReflection(userId, date), data);
      void queryClient.invalidateQueries({ queryKey: ["workspace", userId, "daily-reflections"] });
    },
  });
}
