"use client";

import { useEffect } from "react";

const RELOAD_KEY = "daymark-sw-reloaded";

/**
 * Registers `/sw.js`; only an authenticated workspace can prepare private
 * offline reads. The fallback is public and has no account data.
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !window.isSecureContext
    ) {
      return;
    }

    const register = () => {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // Ignore registration errors in restricted or private browser modes
        });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }

    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  // When a new worker takes over, reload once so the page uses fresh compiled
  // chunks rather than modules cached by the previous worker. Guarded so it
  // cannot loop, and skipped on a first-ever install (no prior controller).
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    const hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (!hadController) return;
      try {
        if (window.sessionStorage.getItem(RELOAD_KEY)) return;
        window.sessionStorage.setItem(RELOAD_KEY, "1");
      } catch {
        // Storage may be unavailable; still reload once for this page load.
      }
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  return null;
}
