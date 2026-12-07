"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { apiFetch, errorMessage } from "@/lib/api";
import { clearWeeklyJournal } from "@/lib/weekly-journal-storage";
import { clearWorkspaceDevice } from "@/lib/workspace-device";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";

/** After server deletion, also discard this account's local journal and offline queue. */
export function useDeleteAccount() {
  const userId = useWorkspaceUserId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (confirmation: string) =>
      apiFetch<{ deleted: boolean }>("/api/account", {
        method: "DELETE",
        body: JSON.stringify({ confirmation }),
      }),
    onSuccess: async () => {
      useWorkspaceUIStore.getState().clearPending(userId, true);
      try { clearWeeklyJournal(userId); } catch { /* Browser storage may be disabled. */ }
      await clearWorkspaceDevice().catch(() => undefined);
      queryClient.clear();
      window.location.replace("/");
    },
    onError: (error) => toast.error("Could not delete account", { description: errorMessage(error) }),
  });
}
