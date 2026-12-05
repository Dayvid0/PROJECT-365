"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch, errorMessage } from "@/lib/api";
import { workspaceKeys } from "@/lib/query/query-keys";
import type { SavedQuote } from "@/lib/quotes/types";

interface FavoritesResponse {
  quotes: SavedQuote[];
}

/** Saved quotes for the signed-in person. Private and scoped by user id. */
export function useQuoteFavorites(userId: string, enabled = true) {
  return useQuery({
    queryKey: workspaceKeys.quoteFavorites(userId),
    queryFn: () => apiFetch<FavoritesResponse>("/api/quotes/favorites"),
    staleTime: 60_000,
    enabled,
  });
}

export function useToggleQuoteFavorite(userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (variables: { quoteId: number; saved: boolean }) => {
      if (variables.saved) {
        return apiFetch<{ removed: boolean }>(
          `/api/quotes/favorites?quoteId=${encodeURIComponent(String(variables.quoteId))}`,
          { method: "DELETE" }
        );
      }
      return apiFetch<{ saved: boolean }>("/api/quotes/favorites", {
        method: "POST",
        body: JSON.stringify({ quoteId: variables.quoteId }),
      });
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: workspaceKeys.quoteFavorites(userId),
      });
      toast.success(variables.saved ? "Quote removed" : "Quote saved");
    },
    onError: (error) =>
      toast.error("Could not update saved quotes", {
        description: errorMessage(error),
      }),
  });
}
