"use client";

import { useEffect, useRef } from "react";
import { screenForPath } from "@/domain/platform-analytics";
import { hasUsageConsent, sendsPrivacySignal } from "@/lib/platform-analytics-client";

const MAX_MESSAGE = 300;

/**
 * Reports uncaught client errors to the owner dashboard. Same consent gate as
 * usage events (opted-in browsers only, never with a privacy signal), deduped
 * per unique name+message for the session, sanitized to fixed short fields.
 */
export function PlatformErrorBeacon() {
  const sentRef = useRef(new Set<string>());

  useEffect(() => {
    const send = (name: string, message: string) => {
      if (!hasUsageConsent() || sendsPrivacySignal() || !crypto.randomUUID) return;
      const cleanName = name.slice(0, 100);
      const cleanMessage = message.replace(/\s+/g, " ").trim().slice(0, MAX_MESSAGE);
      if (!cleanMessage) return;
      const key = `${cleanName}|${cleanMessage.slice(0, 120)}`;
      if (sentRef.current.has(key)) return;
      if (sentRef.current.size > 50) sentRef.current.clear();
      sentRef.current.add(key);
      const screen = screenForPath(window.location.pathname);
      void fetch("/api/platform/errors", {
        method: "POST",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          name: cleanName,
          message: cleanMessage,
          ...(screen ? { screen } : {}),
        }),
      }).catch(() => {});
    };

    const onError = (event: ErrorEvent) => {
      send(event.error instanceof Error ? event.error.name : "Error", event.message || "Uncaught error");
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      send(
        reason instanceof Error ? reason.name : "UnhandledRejection",
        reason instanceof Error ? reason.message : String(reason),
      );
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
