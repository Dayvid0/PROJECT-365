"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  hasUsageConsent,
  sendsPrivacySignal,
  USAGE_CHOICE_CHANGED,
  usageChoiceCookie,
} from "@/lib/platform-analytics-client";

const DISMISSED_KEY = "daymark:usage-choice-dismissed";

const subscribeFocus = (onChange: () => void) => {
  window.addEventListener("focus", onChange);
  return () => window.removeEventListener("focus", onChange);
};

/**
 * First-visit measurement choice. Shown once per browser (until a choice
 * cookie exists) on pages other than the dedicated privacy page, and never
 * when the browser sends a privacy signal. "No thanks" is remembered in
 * localStorage so the prompt does not return; "Allow" goes through the same
 * consent endpoint as the privacy page and resumes screen-view reporting.
 */
export function UsageConsentPrompt() {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);

  const eligible = useSyncExternalStore(
    subscribeFocus,
    () => {
      if (pathname === "/usage-privacy") return false;
      if (usageChoiceCookie()) return false;
      if (sendsPrivacySignal()) return false;
      try {
        return !window.localStorage.getItem(DISMISSED_KEY);
      } catch {
        return true;
      }
    },
    () => false,
  );

  if (!eligible || dismissed) return null;

  const choose = async (enabled: boolean) => {
    setBusy(true);
    try {
      await fetch("/api/platform/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        referrerPolicy: "no-referrer",
        body: JSON.stringify({ enabled }),
      }).catch(() => {});
      if (enabled && hasUsageConsent()) {
        window.dispatchEvent(new Event(USAGE_CHOICE_CHANGED));
      }
      if (!enabled) {
        try {
          window.localStorage.setItem(DISMISSED_KEY, "1");
        } catch {
          // Ignore.
        }
      }
    } finally {
      setBusy(false);
      setDismissed(true);
    }
  };

  return (
    <div
      role="region"
      aria-label="Usage measurement choice"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl border border-border bg-card p-4 shadow-lg sm:left-auto sm:right-4 sm:mx-0"
    >
      <p className="text-sm text-foreground">
        Allow Daymark to count this browser&apos;s visits and a few feature actions? Only totals
        reach the owner — no personal content.{" "}
        <a href="/usage-privacy" className="underline">
          Usage privacy
        </a>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void choose(true)}>
          Allow measurement
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void choose(false)}>
          No thanks
        </Button>
      </div>
    </div>
  );
}
