"use client";

import { useQuery } from "@tanstack/react-query";
import type { VaultResponse } from "@/domain/vault";
import { apiFetch } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

/** The global ETHOS Vault reward catalogue (read-only). */
export function useVaultRewards(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.vault(userId),
    queryFn: () =>
      apiFetch<VaultResponse>("/api/workspace/vault", scopedRequest(userId)),
    networkMode: "always",
  });
}
