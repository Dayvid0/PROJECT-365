"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { JournalDraft } from "@/lib/journal-editor";

type LeaveHandler = (proceed: () => void, opener?: HTMLElement) => void;

function createNavigationSession() {
  let onLeave: LeaveHandler | null = null;
  // Only this mounted authenticated workspace can recover the draft. No storage or syncing.
  let journalDraft: JournalDraft | null = null;
  return {
    register(handler: LeaveHandler) {
      onLeave = handler;
      return () => { if (onLeave === handler) onLeave = null; };
    },
    intercept(proceed: () => void, opener?: HTMLElement) {
      if (!onLeave) return false;
      onLeave(proceed, opener);
      return true;
    },
    getJournalDraft: () => journalDraft,
    retainJournalDraft(draft: JournalDraft | null) { journalDraft = draft; },
  };
}

const NavigationContext = createContext<(ReturnType<typeof createNavigationSession> & {
  push: ReturnType<typeof useRouter>["push"];
}) | null>(null);

export function WorkspaceNavigationProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [session] = useState(createNavigationSession);
  const navigation = useMemo(() => ({ ...session, push: router.push }), [session, router]);
  return <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>;
}

export function useWorkspaceNavigation() {
  return useContext(NavigationContext);
}
