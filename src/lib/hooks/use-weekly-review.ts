"use client";

import { useQuery } from "@tanstack/react-query";
import type { WeeklyReview } from "@/domain/types";
import type { WeeklyReviewWeek } from "@/domain/weekly-review";
import { apiFetch } from "@/lib/api";
import { workspaceKeys } from "@/lib/query/query-keys";

interface WeeklyReviewResponse {
  review: WeeklyReview;
}

interface WeeklyReviewWeeksResponse {
  weeks: WeeklyReviewWeek[];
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

export function useWeeklyReviewWeeks(userId: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: workspaceKeys.weeklyReviewWeeks(userId),
    queryFn: () =>
      apiFetch<WeeklyReviewWeeksResponse>("/api/workspace/weekly-review?list=weeks"),
    networkMode: "always",
    enabled: opts?.enabled ?? true,
  });
}
