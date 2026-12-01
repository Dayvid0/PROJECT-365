"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { authClient } from "@/lib/auth-client";
import { clearWorkspaceDevice } from "@/lib/workspace-device";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";

/**
 * Local sign-out is never blocked by a failed queue flush or a flaky network.
 * The queued writes are discarded so they cannot leak into the next session.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  const userId = useWorkspaceUserId();

  return async function signOut(): Promise<void> {
    useWorkspaceUIStore.getState().clearPending(userId, true);
    await clearWorkspaceDevice().catch(() => undefined);
    let signedOut = false;
    if (navigator.onLine) {
      try { signedOut = !(await authClient.signOut()).error; } catch { /* The device cache is already gone. */ }
    }
    queryClient.clear();
    window.location.replace(signedOut ? "/login" : "/offline");
  };
}
