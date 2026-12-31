"use client";

import { useQuery } from "@tanstack/react-query";
import type { AchievementsResponse } from "@/domain/achievements";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

/** Streaks, milestone progress and earned achievements for the rewards page. */
export function useAchievements(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.achievements(userId),
    queryFn: () =>
      apiFetch<AchievementsResponse>("/api/workspace/achievements", scopedRequest(userId)),
    networkMode: "always",
  });
}
