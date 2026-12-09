"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

const WorkspaceUiContext = createContext<"workspace" | undefined>(undefined);

/** React context reaches portal content; the shell's CSS inheritance does not. */
export function WorkspaceUiScope({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (globalThis.CSS?.supports?.("selector(:has(*))")) return;

    // Older Firefox in the supported Next.js range. Sonner only mounts the
    // actual viewport while it has toasts, so a one-time lookup is not enough.
    const host = document.querySelector("[data-daymark-toast-host]");
    if (!host) return;
    const sync = () => {
      for (const viewport of host.querySelectorAll("[data-sonner-toaster]")) {
        viewport.setAttribute("data-ui-scope", "workspace");
      }
    };
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });
    sync();
    return () => {
      observer.disconnect();
      for (const viewport of host.querySelectorAll("[data-sonner-toaster]")) {
        viewport.removeAttribute("data-ui-scope");
      }
    };
  }, []);

  return <WorkspaceUiContext.Provider value="workspace">{children}</WorkspaceUiContext.Provider>;
}

export function useWorkspaceUiScope() {
  return useContext(WorkspaceUiContext);
}
