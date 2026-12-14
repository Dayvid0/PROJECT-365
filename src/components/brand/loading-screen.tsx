"use client";

import { useEffect, useMemo, useState } from "react";
import { EthosMarkLight } from "./ethos-mark";
import styles from "./loading-screen.module.css";
import { pickFallbackQuote } from "@/lib/quotes/fallback";

/**
 * Branded loading screen (owner mock, 2026-12-14): the light tiger on a
 * cream background matching the app, with the logo's three chevrons as the
 * loader. Sequence: logo + name only, then status line and chevrons, then
 * the daily quote fades in from bundled fallback data (never waits on the
 * network, and fast loads unmount before it ever shows), and after ~8s the
 * slow-connection state reassures that habits are saved on this device.
 */
const STATUS_AT_MS = 800;
const QUOTE_AT_MS = 1000;
const SLOW_AT_MS = 8000;

function localToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function Chevrons() {
  const chevron = (color: string, className?: string) => (
    <svg
      viewBox="0 0 24 12"
      className={`h-3 w-7 ${className ?? ""}`}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 10 L12 3 L21 10"
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  return (
    <div className="flex flex-col items-center -space-y-1.5" aria-hidden="true">
      {chevron("#1f9d55", styles.chevron)}
      {chevron("#d9a400", `${styles.chevron} ${styles.chevronMid}`)}
      {chevron("#d33d34", `${styles.chevron} ${styles.chevronLow}`)}
    </div>
  );
}

export function LoadingScreen() {
  // stage 0: logo only · 1: status + chevrons · 2: quote faded in · 3: slow connection
  const [stage, setStage] = useState(0);
  const quote = useMemo(
    () => pickFallbackQuote({ date: localToday(), surface: "today" }),
    []
  );

  useEffect(() => {
    const timers = [
      window.setTimeout(() => setStage((s) => Math.max(s, 1)), STATUS_AT_MS),
      window.setTimeout(() => setStage((s) => Math.max(s, 2)), QUOTE_AT_MS),
      window.setTimeout(() => setStage((s) => Math.max(s, 3)), SLOW_AT_MS),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  const slow = stage >= 3;

  return (
    <section
      role="status"
      aria-label="Loading ETHOS"
      className="flex min-h-[34rem] w-full flex-col items-center rounded-[2rem] px-6 py-14 text-center sm:min-h-[38rem]"
      style={{
        background:
          "linear-gradient(180deg, #fbf8f1 0%, #f5f1e8 55%, #e9eddc 100%)",
      }}
    >
      <EthosMarkLight className="size-28 drop-shadow-sm sm:size-32" />
      <p className="mt-5 text-sm font-semibold tracking-[0.35em] text-neutral-800 [text-indent:0.35em]">
        ETHOS
      </p>

      <div className="mt-10 flex min-h-40 w-full max-w-md items-center justify-center">
        {slow ? (
          <div aria-live="polite">
            <h2 className="font-serif text-2xl font-medium text-neutral-900">
              Taking longer than usual
            </h2>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-neutral-600">
              Your connection looks slow. Your habits are saved on this device
              and will sync when it&apos;s back.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#f2c744] px-5 py-3 text-sm font-semibold text-[#141210] shadow-sm transition hover:bg-[#ecc233] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141210]"
              >
                Keep trying
              </button>
              <button
                type="button"
                onClick={() => {
                  // Full navigation on purpose: offline, this lets the
                  // service worker serve the cached app shell, which a
                  // client-side router push (RSC fetch) cannot.
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  window.location.href = "/app";
                }}
                className="rounded-xl border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-neutral-800 shadow-sm transition hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-800"
              >
                Open offline
              </button>
            </div>
          </div>
        ) : (
          <blockquote
            className={`transition-opacity duration-700 ${
              stage >= 2 ? "opacity-100" : "opacity-0"
            }`}
            aria-hidden={stage < 2}
          >
            <p className="font-serif text-[1.45rem] leading-snug text-neutral-800">
              &ldquo;{quote.text}&rdquo;
            </p>
            <footer className="mt-3 text-sm text-neutral-500">{quote.author}</footer>
          </blockquote>
        )}
      </div>

      <div className="mt-auto flex flex-col items-center gap-4 pt-10">
        {stage >= 1 ? (
          <>
            <Chevrons />
            <p className="text-sm text-neutral-600" aria-live="polite">
              {slow ? "Still connecting…" : "Getting your day ready…"}
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}
