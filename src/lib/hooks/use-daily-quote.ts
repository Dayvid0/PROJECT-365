"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { pickFallbackQuote } from "@/lib/quotes/fallback";
import type { DailyQuote, QuoteSurface } from "@/lib/quotes/types";

/**
 * Fetch the cached daily quote. The bundled fallback renders immediately (and
 * remains if the request fails), so the card never flashes empty or offline.
 */
export function useDailyQuote(options: {
  date: string;
  surface: QuoteSurface;
  seed?: string;
  enabled?: boolean;
}) {
  const { date, surface, seed = "", enabled } = options;
  const fallback = pickFallbackQuote({ date, surface, seed });

  return useQuery({
    // Versioned key so a deploy that adds fields (quote id, source) cannot keep
    // serving an older cached payload from a previous session.
    queryKey: ["quotes", "daily", "v2", surface, date, seed],
    queryFn: async () => {
      const params = new URLSearchParams({ date, surface });
      if (seed) params.set("seed", seed);
      const payload = await apiFetch<{ quote: DailyQuote }>(
        `/api/quotes/today?${params.toString()}`
      );
      return payload.quote;
    },
    enabled: enabled ?? Boolean(date),
    staleTime: 6 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    placeholderData: fallback,
    retry: 1,
  });
}

export { pickFallbackQuote };
