"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { CHOICE_COOKIE } from "@/domain/platform-analytics";
import {
  hasUsageConsent,
  sendsPrivacySignal,
  usageChoiceCookie,
  USAGE_CHOICE_CHANGED,
} from "@/lib/platform-analytics-client";

const subscribe = (listener: () => void) => {
  window.addEventListener(USAGE_CHOICE_CHANGED, listener);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener(USAGE_CHOICE_CHANGED, listener);
    window.removeEventListener("focus", listener);
  };
};
const current = () => usageChoiceCookie() ?? "off";

export function UsageChoice({
  enabled,
  serverSignal,
}: {
  enabled: boolean;
  serverSignal: boolean;
}) {
  const choice = useSyncExternalStore(subscribe, current, () => "loading");
  const blocked = serverSignal || (choice !== "loading" && sendsPrivacySignal());
  const withdrawing = choice === "yes" || choice === "erase-pending";
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function change() {
    setBusy(true);
    try {
      if (withdrawing) {
        document.cookie = `${CHOICE_COOKIE}=erase-pending; Path=/; Max-Age=7776000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
        window.dispatchEvent(new Event(USAGE_CHOICE_CHANGED));
      }
      const res = await fetch("/api/platform/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        referrerPolicy: "no-referrer",
        body: JSON.stringify({ enabled: !withdrawing }),
      });
      if (!res.ok || hasUsageConsent() === withdrawing) throw new Error();
      window.dispatchEvent(new Event(USAGE_CHOICE_CHANGED));
      setMessage(
        withdrawing
          ? "Measurement is off. Records for this browser identifier were deleted."
          : "Measurement is on for this browser."
      );
    } catch {
      setMessage(
        withdrawing
          ? "Erasure was not confirmed. Reconnect and retry to finish deleting records."
          : "Could not enable measurement. Check your connection and cookie settings, then try again."
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <p>
        Optional first-party measurement is off by default. If you allow it, Daymark counts visits
        and a few feature actions from this browser, including signed-out visits. The owner sees
        totals only.
      </p>
      {!enabled && <p>Measurement is not enabled on this deployment.</p>}
      {blocked && <p>Your browser’s privacy signal keeps measurement off.</p>}
      {(withdrawing || (enabled && !blocked)) && (
        <Button
          type="button"
          variant="outline"
          onClick={change}
          disabled={busy || choice === "loading"}
        >
          {choice === "erase-pending"
            ? "Retry erasing this browser’s usage"
            : withdrawing
              ? "Turn off and erase this browser’s usage"
              : "Allow usage measurement"}
        </Button>
      )}
      <p role="status">{message}</p>
    </div>
  );
}
