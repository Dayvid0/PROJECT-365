"use client";

import { useQuery } from "@tanstack/react-query";
import type { ResolveWalletResponse } from "@/domain/resolve";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export const DEFAULT_RESOLVE_WALLET_PAGE_SIZE = 20;

export function useResolveWallet(
  userId: string,
  options: { limit?: number; offset?: number } = {}
) {
  const limit = options.limit ?? DEFAULT_RESOLVE_WALLET_PAGE_SIZE;
  const offset = options.offset ?? 0;
  return useQuery({
    queryKey: workspaceKeys.resolveWallet(userId, limit, offset),
    queryFn: () =>
      apiFetch<ResolveWalletResponse>(
        `/api/workspace/resolve/wallet?limit=${limit}&offset=${offset}`,
        scopedRequest(userId)
      ),
    networkMode: "always",
  });
}
