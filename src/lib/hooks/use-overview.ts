"use client";

import { useQuery } from "@tanstack/react-query";
import type { OverviewResponse } from "@/domain/overview";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export function useOverview(userId: string, date: string) {
  return useQuery({
    queryKey: workspaceKeys.overview(userId, date),
    queryFn: () => apiFetch<OverviewResponse>(`/api/workspace/overview?date=${encodeURIComponent(date)}`, scopedRequest(userId)),
    networkMode: "always",
    enabled: Boolean(userId && date),
  });
}
