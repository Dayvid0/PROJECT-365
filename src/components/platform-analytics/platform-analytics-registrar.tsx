"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { screenForPath, VISIT_GAP } from "@/domain/platform-analytics";
import { sendUsageEvent, USAGE_CHOICE_CHANGED } from "@/lib/platform-analytics-client";

export function PlatformAnalyticsRegistrar() {
  const path = usePathname();
  const last = useRef({ path: "", at: 0 });
  useEffect(() => {
    const screen = screenForPath(path);
    if (!screen) {
      last.current.path = "";
      return;
    }
    function view() {
      if (
        !screen ||
        document.visibilityState !== "visible" ||
        (last.current.path === path && Date.now() - last.current.at < VISIT_GAP)
      )
        return;
      last.current = { path, at: Date.now() };
      sendUsageEvent({
        name: "screen_viewed",
        screen,
        viewport:
          window.innerWidth < 768 ? "compact" : window.innerWidth < 1024 ? "medium" : "wide",
      });
    }
    function changed() {
      last.current.path = "";
      view();
    }
    view();
    document.addEventListener("visibilitychange", view);
    window.addEventListener(USAGE_CHOICE_CHANGED, changed);
    return () => {
      document.removeEventListener("visibilitychange", view);
      window.removeEventListener(USAGE_CHOICE_CHANGED, changed);
    };
  }, [path]);
  return null;
}
