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
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [deviceEndpoint, setDeviceEndpoint] = useState<string | null>(null);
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
      if (!cancelled) {
        setEnabled(isEnabled);
        setDeviceSubscribed(isEnabled);
        setDeviceEndpoint(subscription?.endpoint ?? null);
      }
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
      setDeviceEndpoint(subscription.endpoint);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      return true;
    },
    onSuccess: (ok) => {
      if (ok) {
        setEnabled(true);
        setDeviceSubscribed(true);
      }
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
    onSuccess: () => {
      setEnabled(false);
      setDeviceSubscribed(false);
      setDeviceEndpoint(null);
    },
    onError: () => undefined,
  });

  /** Forces a fresh subscription for this device. Use when the server says it
   *  delivered but this device shows nothing (stale or orphaned endpoint). */
  const resubscribe = useMutation({
    mutationFn: async () => {
      if (typeof window === "undefined" || typeof Notification === "undefined") {
        throw new Error("Notifications are not supported here.");
      }
      if (!publicKey) throw new Error("Push is not configured on the server.");
      const nextPermission = Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted") throw new Error(`Permission is ${nextPermission}, not granted.`);
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) await existing.unsubscribe();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await apiFetch("/api/workspace/push/subscribe", {
        method: "PUT",
        body: JSON.stringify({ endpoint: subscription.endpoint, keys: subscriptionKeys(subscription) }),
      });
      setEnabled(true);
      setDeviceSubscribed(true);
      setDeviceEndpoint(subscription.endpoint);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      return subscription.endpoint;
    },
  });

  const send = useMutation({
    mutationFn: async (habitId: string) =>
      apiFetch<{ sent: boolean; failure: string | null }>("/api/workspace/push/send", {
        method: "POST",
        body: JSON.stringify({ habitId }),
      }),
  });

  /** Shows a notification from this device's service worker, without the server
   *  or push service. Isolates OS/permission problems from subscription problems. */
  const testLocal = useMutation({
    mutationFn: async () => {
      if (typeof window === "undefined" || typeof Notification === "undefined") {
        throw new Error("Notifications are not supported here.");
      }
      if (Notification.permission !== "granted") {
        throw new Error(`Permission is ${Notification.permission}, not granted.`);
      }
      const registration = await navigator.serviceWorker.ready;
      const options = {
        body: "If you see this, notifications work on this device.",
        icon: "/icons/icon-notification.png",
        badge: "/icons/icon-notification.png",
        vibrate: [200, 100, 200],
        tag: "daymark-device-test",
        data: { url: "/app/today" },
      } as NotificationOptions & { vibrate: number[] };
      await registration.showNotification("Daymark device test", options);
      return true;
    },
  });

  /** Reads the service worker build and the last push receipt cached on this
   *  device. Proves whether a push reached the worker at all. */
  const checkDelivery = useMutation({
    mutationFn: async () => {
      if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
        throw new Error("Service workers are not available here.");
      }
      const registration = await navigator.serviceWorker.ready;
      const worker = registration.active;
      const build = await new Promise<string>((resolve) => {
        if (!worker) {
          resolve("no active service worker");
          return;
        }
        const channel = new MessageChannel();
        const timer = window.setTimeout(() => resolve("no response (outdated service worker)"), 2000);
        channel.port1.onmessage = (event) => {
          window.clearTimeout(timer);
          resolve(String(event.data?.build ?? "unknown"));
        };
        worker.postMessage({ type: "DAYMARK_SW_INFO" }, [channel.port2]);
      });
      let lastPush: { at?: number; title?: string | null } | null = null;
      try {
        const cache = await caches.open("daymark-debug");
        const response = await cache.match("/__daymark__/last-push");
        if (response) lastPush = await response.json();
      } catch {
        lastPush = null;
      }
      return { build, lastPush };
    },
  });

  const refreshWorker = useMutation({
    mutationFn: async () => {
      if (typeof window !== "undefined" && "serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.ready;
        await registration.update();
      }
      if (typeof window !== "undefined") window.location.reload();
      return true;
    },
  });

  const supported = typeof window !== "undefined" && typeof Notification !== "undefined" && "serviceWorker" in navigator && Boolean(publicKey);
  const pushError = enable.error ?? disable.error ?? resubscribe.error ?? send.error ?? testLocal.error ?? checkDelivery.error;

  return {
    supported,
    permission,
    enabled,
    deviceSubscribed,
    deviceEndpoint,
    enable,
    disable,
    resubscribe,
    send,
    testLocal,
    checkDelivery,
    refreshWorker,
    error: pushError,
  };
}
