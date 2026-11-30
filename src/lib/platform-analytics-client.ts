import { CHOICE_COOKIE, type UsageEvent } from "@/domain/platform-analytics";

export const USAGE_CHOICE_CHANGED = "daymark:usage-choice";
export function usageChoiceCookie() {
  return document.cookie
    .split(/;\s*/)
    .find((entry) => entry.startsWith(`${CHOICE_COOKIE}=`))
    ?.slice(CHOICE_COOKIE.length + 1);
}
export function hasUsageConsent() {
  return usageChoiceCookie() === "yes";
}
export function sendsPrivacySignal() {
  return (
    typeof navigator !== "undefined" &&
    (navigator.doNotTrack === "1" ||
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true)
  );
}

export function sendUsageEvent(
  event: Extract<UsageEvent, { name: "screen_viewed" }> | { name: "weekly_review_opened" }
) {
  if (!hasUsageConsent() || sendsPrivacySignal() || !crypto.randomUUID) return false;
  void fetch("/api/platform/events", {
    method: "POST",
    credentials: "same-origin",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: crypto.randomUUID(), ...event }),
  }).catch(() => {
    /* Optional measurement is never queued or retried. */
  });
  return true;
}
