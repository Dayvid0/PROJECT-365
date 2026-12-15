"use client";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";
import type { InsightsPayload } from "@/server/dal/insights-repository";
import type { YearReviewPayload } from "@/server/dal/year-review-repository";

export function useInsights(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.insights(userId),
    queryFn: () => apiFetch<{ insights: InsightsPayload }>("/api/workspace/insights", scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useYearReview(userId: string, year: number) {
  return useQuery({
    queryKey: workspaceKeys.yearReview(userId, year),
    queryFn: () =>
      apiFetch<{ review: YearReviewPayload }>(
        `/api/workspace/year-review?year=${encodeURIComponent(String(year))}`,
        scopedRequest(userId)
      ),
    networkMode: "always",
  });
}
