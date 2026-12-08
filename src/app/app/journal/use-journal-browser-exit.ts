"use client";

import { useLayoutEffect } from "react";

interface BrowserNavigateEvent extends Event {
  navigationType: string;
  destination: { key: string; sameDocument: boolean; url: string };
}

interface BrowserNavigation extends EventTarget {
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
}

/** Block cancelable browser Back/Forward without inserting synthetic history entries. */
export function useJournalBrowserExit(dirty: boolean, isLeaving: () => boolean, requestLeave: (proceed: () => void) => void) {
  useLayoutEffect(() => {
    if (!dirty) return;
    const navigation = (window as Window & { navigation?: BrowserNavigation }).navigation;
    function warn(event: BeforeUnloadEvent) {
      if (isLeaving()) return;
      event.preventDefault();
      event.returnValue = true;
    }
    const onNavigate: EventListener = (event) => {
      const { navigationType, destination } = event as BrowserNavigateEvent;
      if (isLeaving() || navigationType !== "traverse" || !destination.sameDocument || !event.cancelable) return;
      const next = new URL(destination.url);
      if (next.pathname === window.location.pathname) return;
      event.preventDefault();
      requestLeave(() => {
        const result = navigation!.traverseTo(destination.key);
        // The entry can disappear (for example if browser history changes while the prompt is open).
        void Promise.allSettled([result.committed, result.finished]);
      });
    };
    window.addEventListener("beforeunload", warn);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      window.removeEventListener("beforeunload", warn);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [dirty, isLeaving, requestLeave]);
}
