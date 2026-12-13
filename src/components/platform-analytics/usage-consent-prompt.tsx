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

const DISMISSED_KEY = "ethos:usage-choice-dismissed";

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
    // Slim docked bar (QA D6): one compact row that sits above the mobile
    // compact nav instead of covering primary controls at the viewport edge.
    <div
      role="region"
      aria-label="Usage measurement choice"
      className="fixed inset-x-3 bottom-[calc(var(--ws-compact-bar-size,4.25rem)+0.75rem)] z-50 flex flex-col gap-2 rounded-xl border border-border bg-card p-3 shadow-lg sm:inset-x-auto sm:right-4 lg:bottom-4 sm:max-w-lg sm:flex-row sm:items-center sm:gap-3 sm:p-3.5"
    >
      <p className="min-w-0 flex-1 text-xs leading-snug text-foreground sm:text-sm">
        Allow ETHOS to count this browser&apos;s visits and a few feature actions? Only totals
        reach the owner — no personal content.{" "}
        <a href="/usage-privacy" className="underline">
          Usage privacy
        </a>
      </p>
      <div className="flex shrink-0 flex-wrap gap-2">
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
