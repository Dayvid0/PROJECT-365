"use client";

import { useQuery } from "@tanstack/react-query";
import type { WeeklyReview } from "@/domain/types";
import { apiFetch } from "@/lib/api";
import { workspaceKeys } from "@/lib/query/query-keys";

interface WeeklyReviewResponse {
  review: WeeklyReview;
}

export function useWeeklyReview(userId: string, week: string) {
  return useQuery({
    queryKey: workspaceKeys.weeklyReview(userId, week),
    queryFn: () =>
      apiFetch<WeeklyReviewResponse>(
        `/api/workspace/weekly-review?week=${encodeURIComponent(week)}`
      ),
    enabled: Boolean(week),
  });
}
