"use client";

import { createContext, useContext } from "react";

const WorkspaceUserContext = createContext<string | null>(null);
const WorkspaceDisplayNameContext = createContext<string | null>(null);

/**
 * Supplies the authenticated userId and display name resolved by the server
 * layout. The name is available during SSR so pages can render identity text
 * that matches on hydration instead of waiting for a client query.
 */
export function WorkspaceProvider({
  userId,
  displayName,
  children,
}: {
  userId: string;
  displayName?: string;
  children: React.ReactNode;
}) {
  return (
    <WorkspaceUserContext.Provider value={userId}>
      <WorkspaceDisplayNameContext.Provider value={displayName?.trim() || null}>
        {children}
      </WorkspaceDisplayNameContext.Provider>
    </WorkspaceUserContext.Provider>
  );
}

export function useWorkspaceUserId(): string {
  const userId = useContext(WorkspaceUserContext);
  if (!userId) throw new Error("useWorkspaceUserId must be used inside WorkspaceProvider.");
  return userId;
}

/** The signed-in user's display name from the server layout, or null. */
export function useWorkspaceDisplayName(): string | null {
  return useContext(WorkspaceDisplayNameContext);
}
