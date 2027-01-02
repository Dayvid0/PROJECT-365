"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

export interface KeepScreenAwakeResult {
  /** Whether the browser exposes the Screen Wake Lock API. */
  supported: boolean;
  /** Whether a screen wake lock is currently held. */
  held: boolean;
}

type WakeLockSentinelLike = {
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
};
type WakeLockApiLike = { request: (type: "screen") => Promise<WakeLockSentinelLike> };

function getWakeLockApi(): WakeLockApiLike | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    wakeLock?: { request?: (type: "screen") => Promise<WakeLockSentinelLike> };
  };
  return nav.wakeLock && typeof nav.wakeLock.request === "function"
    ? (nav.wakeLock as WakeLockApiLike)
    : null;
}

const subscribeNoop = () => () => {};
const getWakeLockSupported = () => getWakeLockApi() !== null;

/** Feature-detects the Screen Wake Lock API (secure context required). */
export function useWakeLockSupported(): boolean {
  return useSyncExternalStore(subscribeNoop, getWakeLockSupported, () => false);
}

/**
 * Keeps the screen awake while `enabled` is true and the document is
 * visible. Mirrors the Screen Wake Lock API lifecycle: the lock is
 * released when the document becomes hidden and must be re-acquired
 * on becoming visible again.
 */
export function useKeepScreenAwake(enabled: boolean): KeepScreenAwakeResult {
  const supported = useWakeLockSupported();
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!enabled || !supported) return;
    const api = getWakeLockApi();
    if (!api) return;
    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        const lock = await api.request("screen");
        if (cancelled) {
          void lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        setHeld(true);
        lock.addEventListener("release", () => {
          if (sentinel === lock) {
            sentinel = null;
            setHeld(false);
          }
        });
      } catch {
        // Denied or unavailable — the reader stays usable.
      }
    };

    const release = () => {
      if (!sentinel) return;
      void sentinel.release().catch(() => {});
      sentinel = null;
      setHeld(false);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
      else release();
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      release();
    };
  }, [enabled, supported]);

  return { supported, held };
}
