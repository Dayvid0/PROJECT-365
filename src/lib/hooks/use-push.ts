"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { workspaceKeys } from "@/lib/query/query-keys";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let index = 0; index < rawData.length; index += 1) output[index] = rawData.charCodeAt(index);
  return output;
}

function subscriptionKeys(subscription: PushSubscription): { p256dh: string; auth: string } {
  const raw = subscription.toJSON() as { keys?: { p256dh?: string; auth?: string } } | null;
  const p256dh = raw?.keys?.p256dh ?? "";
  const auth = raw?.keys?.auth ?? "";
  return { p256dh, auth };
}

/**
 * Optional Web Push control for habit reminders. Delivery itself is gated by the
 * account switch, quiet hours, and the pure reminder policy server-side; this
 * hook only manages the device subscription.
 */
export function usePushNotifications(userId: string) {
  const queryClient = useQueryClient();
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    typeof window === "undefined" || typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );
  const [enabled, setEnabled] = useState(false);
  const [publicKey, setPublicKey] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ publicKey: string | null; configured: boolean }>("/api/workspace/push/vapid-public-key")
      .then((result) => {
        if (!cancelled && result.publicKey) setPublicKey(result.publicKey);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function readEnabled(): Promise<boolean> {
      if (typeof window === "undefined" || typeof Notification === "undefined") return false;
      if (Notification.permission !== "granted") return false;
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      const isEnabled = Boolean(subscription);
      if (!cancelled) setEnabled(isEnabled);
      return isEnabled;
    }
    void readEnabled();
    return () => {
      cancelled = true;
    };
  }, []);

  const enable = useMutation({
    mutationFn: async () => {
      if (typeof window === "undefined" || typeof Notification === "undefined") return false;
      if (!publicKey) throw new Error("Push is not configured on the server.");
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted") return false;
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));
      await apiFetch("/api/workspace/push/subscribe", {
        method: "PUT",
        body: JSON.stringify({ endpoint: subscription.endpoint, keys: subscriptionKeys(subscription) }),
      });
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      return true;
    },
    onSuccess: (ok) => {
      if (ok) setEnabled(true);
    },
    onError: () => {
      setEnabled(false);
    },
  });

  const disable = useMutation({
    mutationFn: async () => {
      if (typeof window === "undefined" || typeof Notification === "undefined") return false;
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
      const endpoint = subscription?.endpoint ?? "";
      if (endpoint) {
        await apiFetch(`/api/workspace/push/unsubscribe?endpoint=${encodeURIComponent(endpoint)}`, { method: "DELETE" });
      }
      return true;
    },
    onSuccess: () => setEnabled(false),
    onError: () => undefined,
  });

  const send = useMutation({
    mutationFn: async (habitId: string) =>
      apiFetch<{ sent: boolean; failure: string | null }>("/api/workspace/push/send", {
        method: "POST",
        body: JSON.stringify({ habitId }),
      }),
  });

  const supported = typeof window !== "undefined" && typeof Notification !== "undefined" && "serviceWorker" in navigator && Boolean(publicKey);
  const pushError = enable.error ?? disable.error ?? send.error;

  return {
    supported,
    permission,
    enabled,
    enable,
    disable,
    send,
    error: pushError,
  };
}
