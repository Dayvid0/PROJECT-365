"use client";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";
import type { InsightsPayload } from "@/server/dal/insights-repository";

export function useInsights(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.insights(userId),
    queryFn: () => apiFetch<{ insights: InsightsPayload }>("/api/workspace/insights", scopedRequest(userId)),
    networkMode: "always",
  });
}
