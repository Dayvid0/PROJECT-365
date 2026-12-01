import { WORKSPACE_QUEUE_KEY } from "@/stores/workspace-ui-store";

export const WORKSPACE_RESET_KEY = "daymark-workspace-reset";

/** Invalidate other open tabs and purge private device storage before changing sessions. */
export async function clearWorkspaceDevice(): Promise<void> {
  try {
    localStorage.removeItem(WORKSPACE_QUEUE_KEY);
    localStorage.removeItem("project365-offline-v1");
    localStorage.setItem(WORKSPACE_RESET_KEY, crypto.randomUUID());
  } catch { /* Storage may be disabled. */ }

  if ("serviceWorker" in navigator) {
    const worker = navigator.serviceWorker.controller ?? (await navigator.serviceWorker.getRegistration())?.active;
    if (worker) {
      const cleared = await new Promise<boolean>((resolve) => {
        const channel = new MessageChannel();
        const finish = (ok: boolean) => { channel.port1.close(); window.clearTimeout(timeout); resolve(ok); };
        const timeout = window.setTimeout(() => finish(false), 1250);
        channel.port1.onmessage = (event) => finish(event.data === true);
        try { worker.postMessage({ type: "DAYMARK_CLEAR_WORKSPACE" }, [channel.port2]); } catch { finish(false); }
      });
      if (cleared) return;
    }
  }

  if ("caches" in window) {
    await Promise.all((await caches.keys()).filter((key) => /^daymark-(?:meta|private)-v\d+/.test(key))
      .map((key) => caches.delete(key))).catch(() => undefined);
  }
}
