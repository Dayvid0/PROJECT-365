"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  NewYearCampaignChoice,
  NewYearCampaignResponse,
} from "@/domain/new-year-campaign";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

/** ETHOS 2027 New Year campaign state for the signed-in user. */
export function useNewYearCampaign(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.newYearCampaign(userId),
    queryFn: () =>
      apiFetch<NewYearCampaignResponse>(
        "/api/workspace/new-year-campaign",
        scopedRequest(userId)
      ),
    networkMode: "always",
  });
}

/** Acknowledges ("primary") or defers ("later") the campaign welcome. */
export function useRespondToNewYearCampaign(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (choice: NewYearCampaignChoice) =>
      apiFetch<NewYearCampaignResponse>("/api/workspace/new-year-campaign/respond", {
        ...scopedRequest(userId),
        method: "POST",
        body: JSON.stringify({ choice }),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(workspaceKeys.newYearCampaign(userId), data);
    },
  });
}
