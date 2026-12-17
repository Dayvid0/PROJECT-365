"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Maximize, Minimize, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getBookFile } from "@/lib/reading/pdf-store";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { cn } from "@/lib/utils";
import {
  ReaderOptionsSheet,
  loadReaderPrefs,
  saveReaderPrefs,
  type ReaderPrefs,
} from "@/components/reading/mobile-reader-sheets";

function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export interface ReaderProgressDelta {
  /** Furthest page viewed this burst (1-based, absolute). */
  furthestPage: number;
  /** Newly reached pages since the last flush. */
  pagesReadDelta: number;
  /** Active (visible-tab) seconds since the last flush. */
  minutesDeltaSeconds: number;
  /** Page the reader was opened on. */
  burstStartPage: number;
}

/** Summary passed to onClose for the mobile "Nice session" sheet. */
export interface ReaderCloseSummary {
  bookId: string;
  title: string;
  startPage: number;
  endPage: number;
  furthestPage: number;
  pagesAdvanced: number;
  activeSeconds: number;
}

const subscribeNoop = () => () => {};

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  const getSnapshot = () => (typeof window !== "undefined" ? window.matchMedia(query).matches : false);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

type WakeLockSentinelLike = { release: () => Promise<void> };

function wakeLockApi(): { request: (type: "screen") => Promise<WakeLockSentinelLike> } | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    wakeLock?: { request?: (type: "screen") => Promise<WakeLockSentinelLike> };
  };
  return nav.wakeLock && typeof nav.wakeLock.request === "function"
    ? (nav.wakeLock as { request: (type: "screen") => Promise<WakeLockSentinelLike> })
    : null;
}

function positionKey(bookId: string) {
  return `daymark-reading-pos:${bookId}`;
}

/** Definitive open/render failure reasons (owner, 2026-12-12). */
function openFailureReason(error: unknown, stage: "open" | "render"): string {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (name === "PasswordException" || /password/i.test(message)) {
    return "This PDF is password-protected. Remove the password and try again.";
  }
  if (name === "InvalidPDFException" || /invalid pdf|no pdf header|missing pdf/i.test(message)) {
    return "This PDF file is corrupted or incomplete, so ETHOS can't open it. Re-upload a clean copy.";
  }
  const detail = message ? `: ${message}` : "";
  return stage === "open"
    ? `Could not open this PDF on this device${detail}.`
    : `Could not render this page${detail}.`;
}

function readPosition(bookId: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(positionKey(bookId));
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Minimal PDF.js reader: single-page canvas rendering with fit-width zoom,
 * keyboard/touch navigation, and burst-based progress reporting. The file
 * itself comes from on-device storage (see lib/reading/pdf-store); every
 * flush reports only the delta since the previous flush, so the hub can
 * merge it into today's session idempotently.
 */
export function PdfReader({
  bookId,
  title,
  storedCurrentPage,
  onProgress,
  onClose,
  ruleKind,
  ruleAmount,
  todayBase,
}: {
  bookId: string;
  title: string;
  storedCurrentPage: number;
  onProgress: (delta: ReaderProgressDelta) => void;
  onClose: (summary?: ReaderCloseSummary) => void;
  /** Daily completion rule snapshot at open time, for live goal signals. */
  ruleKind?: "pages" | "minutes";
  ruleAmount?: number;
  /** Pages read (pages kind) or minutes already logged (minutes kind) today before this session. */
  todayBase?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<{ numPages: number; getPage: (n: number) => Promise<unknown> } | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const furthestRef = useRef(1);
  const lastSentRef = useRef({ furthest: 1, seconds: 0 });
  const activeSecondsRef = useRef(0);
  const burstStartRef = useRef(Math.max(1, storedCurrentPage || 1));
  const pointerStartRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const onProgressRef = useRef(onProgress);
  useEffect(() => {
    onProgressRef.current = onProgress;
  });

  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(() => Math.max(1, storedCurrentPage || 1));
  const [pageInput, setPageInput] = useState("");
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [viewMode, setViewMode] = useState<"fit-width" | "fit-page" | "actual">("fit-width");
  const [displayZoomPercent, setDisplayZoomPercent] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeDisplaySeconds, setActiveDisplaySeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const isMobile = useMediaQuery("(max-width: 47.99rem)");
  const [controlsVisible, setControlsVisible] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => loadReaderPrefs());
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number } | null>(null);
  const [keepScreenOn, setKeepScreenOn] = useState(false);
  const wakeLockSupported = useSyncExternalStore(
    subscribeNoop,
    () => wakeLockApi() !== null,
    () => false,
  );

  const updatePrefs = useCallback((next: ReaderPrefs) => {
    setPrefs(next);
    saveReaderPrefs(next);
  }, []);

  // The mobile reader owns the whole screen: hide the floating compact nav
  // while open and restore it on close/unmount.
  useEffect(() => {
    document.documentElement.dataset.readerOpen = "true";
    return () => {
      delete document.documentElement.dataset.readerOpen;
    };
  }, []);

  // Keep screen on (optional): acquire a screen wake lock while visible,
  // release on hidden/off/unmount. Unsupported browsers simply expose the
  // switch as disabled.
  useEffect(() => {
    if (!keepScreenOn) return;
    const api = wakeLockApi();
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
      } catch {
        // Denied or unavailable — the reader stays usable.
      }
    };
    const release = () => {
      if (!sentinel) return;
      void sentinel.release().catch(() => {});
      sentinel = null;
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
  }, [keepScreenOn]);

  const flush = useCallback(() => {
    const furthest = furthestRef.current;
    const seconds = activeSecondsRef.current;
    const pagesDelta = Math.max(0, furthest - lastSentRef.current.furthest);
    const minutesDelta = Math.max(0, seconds - lastSentRef.current.seconds);
    if (pagesDelta === 0 && minutesDelta === 0) return;
    lastSentRef.current = { furthest, seconds };
    onProgressRef.current({
      furthestPage: furthest,
      pagesReadDelta: pagesDelta,
      minutesDeltaSeconds: minutesDelta,
      burstStartPage: burstStartRef.current,
    });
  }, []);

  // Load the document from on-device storage.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { GlobalWorkerOptions, getDocument } = await import("pdfjs-dist");
        GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const stored = await getBookFile(bookId);
        if (!stored) {
          if (!cancelled) { setError("No PDF on this device for this book yet. Upload one from the Reading hub."); setLoading(false); }
          return;
        }
        const buffer = await stored.blob.arrayBuffer();
        const doc = await getDocument({ data: buffer }).promise;
        if (cancelled) return;
        docRef.current = doc as never;
        setNumPages(doc.numPages);
        const resume = Math.min(doc.numPages, readPosition(bookId, Math.max(1, storedCurrentPage || 1)));
        burstStartRef.current = resume;
        furthestRef.current = Math.max(resume, Math.min(storedCurrentPage || 1, doc.numPages));
        sessionBaselineRef.current = furthestRef.current;
        lastSentRef.current = { furthest: furthestRef.current, seconds: 0 };
        setPage(resume);
        setPageInput(String(resume));
        setLoading(false);
      } catch (error) {
        if (!cancelled) { setError(openFailureReason(error, "open")); setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
    // Load once per book; storedCurrentPage is only the resume fallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // Track container size for fit-to-width / fit-to-page scaling (also reacts
  // to fullscreen entry/exit, which resizes the container).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setContainerWidth(el.clientWidth);
      setContainerHeight(el.clientHeight);
    });
    observer.observe(el);
    setContainerWidth(el.clientWidth);
    setContainerHeight(el.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    void rootRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  // Live daily-goal signals: today's progress before this open (snapshotted
  // once so hub re-renders don't double-count) plus this session's gains.
  const [todayBaseSnapshot] = useState(() => todayBase ?? 0);
  const goalCelebratedRef = useRef(false);
  const sessionBaselineRef = useRef(1);
  const [sessionPages, setSessionPages] = useState(0);
  const todayPageCount = todayBaseSnapshot + sessionPages;
  const todayMinuteCount = todayBaseSnapshot + Math.floor(activeDisplaySeconds / 60);
  const goalReached = Boolean(
    ruleKind && ruleAmount && ruleAmount > 0 &&
      (ruleKind === "pages" ? todayPageCount >= ruleAmount : todayMinuteCount >= ruleAmount),
  );

  useEffect(() => {
    if (!goalReached || goalCelebratedRef.current) return;
    goalCelebratedRef.current = true;
    celebrateCompletion({
      emoji: ruleKind === "minutes" ? "⏱️" : "📚",
      label:
        ruleKind === "minutes"
          ? `${ruleAmount} minutes reached — reading goal achieved for today`
          : `Done reading for today — ${ruleAmount} pages reached`,
    });
  }, [goalReached, ruleKind, ruleAmount]);

  const goTo = useCallback((next: number) => {
    setNumPages((total) => {
      const clamped = Math.max(1, Math.min(total || next, next));
      setPage(clamped);
      setPageInput(String(clamped));
      furthestRef.current = Math.max(furthestRef.current, clamped);
      setSessionPages(Math.max(0, furthestRef.current - sessionBaselineRef.current));
      try { window.localStorage.setItem(positionKey(bookId), String(clamped)); } catch { /* private mode */ }
      return total;
    });
  }, [bookId]);

  // Render the current page.
  useEffect(() => {
    const doc = docRef.current as { getPage: (n: number) => Promise<{ getViewport: (v: { scale: number }) => { width: number; height: number }; render: (args: Record<string, unknown>) => { promise: Promise<void>; cancel: () => void } }> } | null;
    const canvas = canvasRef.current;
    if (!doc || !canvas || !numPages || containerWidth === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        let baseScale: number;
        if (isMobile) {
          if (prefs.viewMode === "fit-page" && containerHeight > 0) {
            baseScale = Math.min(containerWidth / base.width, containerHeight / base.height);
          } else if (prefs.viewMode === "custom") {
            baseScale = (containerWidth / base.width) * prefs.customZoom;
          } else {
            baseScale = containerWidth / base.width;
          }
        } else {
          // View modes: fit-width fills the pane width; fit-page fits both
          // dimensions (whole page visible, letterboxed); actual is 100%
          // (96dpi, scale 4/3). The zoom multiplier stacks on any mode.
          baseScale =
            viewMode === "fit-page" && containerHeight > 0
              ? Math.min(containerWidth / base.width, containerHeight / base.height)
              : viewMode === "actual"
                ? 4 / 3
                : containerWidth / base.width;
        }
        const cropScale = isMobile && prefs.cropMargins ? 1.16 : 1;
        const effectiveScale = baseScale * cropScale * (isMobile ? 1 : zoom);
        if (!isMobile) setDisplayZoomPercent(Math.round((effectiveScale / (4 / 3)) * 100));
        const viewport = pdfPage.getViewport({ scale: effectiveScale });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        const canvasWidth = Math.floor(viewport.width);
        const canvasHeight = Math.floor(viewport.height);
        canvas.style.width = `${canvasWidth}px`;
        canvas.style.height = `${canvasHeight}px`;
        setRenderedSize({ width: canvasWidth, height: canvasHeight });
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = pdfPage.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (error) {
        if ((error as { name?: string })?.name !== "RenderingCancelledException") {
          if (!cancelled) setError(openFailureReason(error, "render"));
        }
      }
    })();
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [page, numPages, containerWidth, containerHeight, zoom, viewMode, isMobile, prefs]);

  // Active-time tracking + periodic flush.
  // Only count seconds while the tab is visible, the browser window is focused,
  // and the user has interacted recently (prevents runaway time when the user
  // leaves the browser open or switches to another app).
  useEffect(() => {
    const IDLE_TIMEOUT_MS = 2 * 60 * 1000;
    let lastActivityAt = Date.now();
    let paused = !document.hasFocus() || document.visibilityState !== "visible";

    const markActive = () => {
      lastActivityAt = Date.now();
      if (document.visibilityState === "visible" && document.hasFocus()) {
        paused = false;
      }
    };

    const pauseAndFlush = () => {
      paused = true;
      flush();
    };

    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        pauseAndFlush();
      } else if (document.hasFocus()) {
        markActive();
      }
    };

    const timer = setInterval(() => {
      if (paused) return;
      if (document.visibilityState !== "visible" || !document.hasFocus()) {
        pauseAndFlush();
        return;
      }
      if (Date.now() - lastActivityAt > IDLE_TIMEOUT_MS) {
        pauseAndFlush();
        return;
      }
      activeSecondsRef.current += 1;
      setActiveDisplaySeconds(activeSecondsRef.current);
      if (activeSecondsRef.current % 30 === 0) flush();
    }, 1000);

    const activityEvents = ["pointerdown", "pointermove", "wheel", "keydown", "touchstart", "scroll"] as const;
    for (const evt of activityEvents) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    window.addEventListener("focus", markActive);
    window.addEventListener("blur", pauseAndFlush);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pauseAndFlush);

    return () => {
      clearInterval(timer);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, markActive);
      }
      window.removeEventListener("focus", markActive);
      window.removeEventListener("blur", pauseAndFlush);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pauseAndFlush);
      flush();
    };
  }, [flush]);

  // Keyboard navigation (ignored while typing in inputs).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        goTo(page + 1);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        goTo(page - 1);
      } else if (event.key === "Home") {
        goTo(1);
      } else if (event.key === "End") {
        goTo(numPages);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, numPages, goTo]);

  const close = () => {
    flush();
    const startPage = burstStartRef.current;
    const furthestPage = furthestRef.current;
    onClose({
      bookId,
      title,
      startPage,
      endPage: furthestPage,
      furthestPage,
      pagesAdvanced: Math.max(0, furthestPage - startPage),
      activeSeconds: activeSecondsRef.current,
    });
  };

  // Mobile tap zones: left ~22% previous page, right ~22% next page, middle
  // ~56% toggles chrome. Only short, stationary, primary touches count and
  // pinch-zoom never turns pages.
  const canTapZone = (event: React.PointerEvent<HTMLDivElement>) =>
    isMobile && event.isPrimary && (window.visualViewport?.scale ?? 1) <= 1.05;

  const onCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canTapZone(event)) return;
    pointerStartRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
    };
  };

  const onCanvasPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobile) return;
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || start.id !== event.pointerId || !event.isPrimary) return;
    if ((window.visualViewport?.scale ?? 1) > 1.05) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) > 10) return;
    if (performance.now() - start.t > 300) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
    if (ratio < 0.22) {
      goTo(page - 1);
    } else if (ratio > 0.78) {
      goTo(page + 1);
    } else {
      setControlsVisible((visible) => !visible);
    }
  };

  const onCanvasPointerCancel = () => {
    pointerStartRef.current = null;
  };

  const mobileGoalPill =
    ruleKind === "minutes" && ruleAmount ? (
      <span
        className="shrink-0 rounded-full bg-[#f6ecd2] px-2.5 py-1 text-[11px] font-semibold text-[#7a5510] tabular-nums dark:bg-[#3a3018] dark:text-[#f2c744]"
        role="timer"
        aria-label="Reading time today"
      >
        {formatClock(todayBaseSnapshot * 60 + activeDisplaySeconds)} / {ruleAmount} min
      </span>
    ) : ruleKind === "pages" && ruleAmount ? (
      <span
        className="shrink-0 rounded-full bg-[#f6ecd2] px-2.5 py-1 text-[11px] font-semibold text-[#7a5510] tabular-nums dark:bg-[#3a3018] dark:text-[#f2c744]"
        aria-label="Pages read today"
      >
        {todayPageCount}/{ruleAmount} pages
      </span>
    ) : null;

  const mobileProgress = numPages > 0 ? Math.min(100, (page / numPages) * 100) : 0;

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative flex h-full flex-col bg-background",
        isMobile && "overflow-hidden",
        isMobile && prefs.nightMode && "bg-[#111113]",
      )}
    >
      {!isMobile ? (
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
        {ruleKind === "minutes" && ruleAmount ? (
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium tabular-nums" role="timer" aria-label="Reading time today">
            ⏱ {formatClock(todayBaseSnapshot * 60 + activeDisplaySeconds)} / {ruleAmount} min today
          </span>
        ) : ruleKind === "pages" && ruleAmount ? (
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium tabular-nums" aria-label="Pages read today">
            📖 {todayPageCount}/{ruleAmount} today
          </span>
        ) : null}
        <Button variant="outline" size="sm" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
        <label className="flex items-center gap-1 text-sm">
          <span className="sr-only">Page</span>
          <Input
            className="h-8 w-16"
            inputMode="numeric"
            type="number"
            min={1}
            max={numPages || undefined}
            value={pageInput}
            onChange={(event) => setPageInput(event.target.value)}
            onBlur={() => { const n = Number.parseInt(pageInput, 10); if (Number.isFinite(n)) goTo(n); }}
            onKeyDown={(event) => { if (event.key === "Enter") { const n = Number.parseInt(pageInput, 10); if (Number.isFinite(n)) goTo(n); } }}
          />
          <span className="text-muted-foreground">/ {numPages || "–"}</span>
        </label>
        <Button variant="outline" size="sm" onClick={() => goTo(page + 1)} disabled={numPages > 0 && page >= numPages} aria-label="Next page">
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))} aria-label="Zoom out">−</Button>
        <span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground" aria-label="Current zoom">
          {displayZoomPercent != null ? `${displayZoomPercent}%` : "–"}
        </span>
        <Button variant="outline" size="sm" onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))} aria-label="Zoom in">+</Button>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          <span className="sr-only">Reader view</span>
          <select
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            aria-label="Reader view"
            value={viewMode}
            onChange={(event) => setViewMode(event.target.value as typeof viewMode)}
          >
            <option value="fit-width">Fit width</option>
            <option value="fit-page">Fit page</option>
            <option value="actual">Actual size</option>
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        >
          {isFullscreen ? <Minimize className="size-4" aria-hidden="true" /> : <Maximize className="size-4" aria-hidden="true" />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close reader">
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      ) : null}

      {isMobile && controlsVisible ? (
        <div
          className="absolute inset-x-0 top-0 z-20 flex items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur"
          style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingBottom: "0.5rem" }}
        >
          <button
            type="button"
            onClick={close}
            aria-label="Close reader"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
          <p className="min-w-0 flex-1 truncate text-center text-sm font-semibold">{title}</p>
          {mobileGoalPill ?? <span className="size-11 shrink-0" aria-hidden="true" />}
        </div>
      ) : null}

      <div
        ref={containerRef}
        className={cn(
          "min-h-0 flex-1 overflow-auto",
          isMobile
            ? prefs.nightMode
              ? "bg-[#111113] p-0"
              : "bg-muted/40 p-0"
            : "bg-muted/40 p-3",
        )}
        onPointerDown={isMobile ? onCanvasPointerDown : undefined}
        onPointerUp={isMobile ? onCanvasPointerUp : undefined}
        onPointerCancel={isMobile ? onCanvasPointerCancel : undefined}
      >
        {loading ? (
          <p className={cn("text-sm text-muted-foreground", isMobile && "px-4 pt-16")} role="status">Loading PDF…</p>
        ) : error ? (
          <p className={cn("text-sm text-destructive", isMobile && "px-4 pt-16")} role="alert">{error}</p>
        ) : (
          <div
            className={cn("flex justify-center", isMobile && "min-h-full")}
            style={isMobile && prefs.brightness < 1 ? { filter: `brightness(${prefs.brightness})` } : undefined}
          >
            <div
              className={cn(
                "flex justify-center",
                isMobile && prefs.cropMargins && "items-center overflow-hidden",
              )}
              style={
                isMobile && prefs.cropMargins && renderedSize
                  ? {
                      width: Math.floor(renderedSize.width / 1.16),
                      height: Math.floor(renderedSize.height / 1.16),
                    }
                  : undefined
              }
            >
              <canvas
                ref={canvasRef}
                className={cn("rounded bg-white shadow", isMobile && "rounded-none shadow-none")}
                style={isMobile && prefs.nightMode ? { filter: "invert(0.92) hue-rotate(180deg)" } : undefined}
                aria-label={`Page ${page} of ${numPages}`}
              />
            </div>
          </div>
        )}
      </div>

      {isMobile && controlsVisible ? (
        <div
          className="absolute inset-x-0 bottom-0 z-20 space-y-2 border-t border-border bg-background/95 px-4 pt-3 backdrop-blur"
          style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={1}
              max={numPages || 1}
              value={Math.min(page, numPages || 1)}
              onChange={(event) => goTo(Number.parseInt(event.target.value, 10))}
              className="h-11 min-w-0 flex-1 accent-[#F2C744]"
              aria-label="Page"
            />
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {page} / {numPages || "–"}
            </span>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <button
              type="button"
              onClick={() => goTo(page - 1)}
              disabled={page <= 1}
              aria-label="Previous page"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card disabled:opacity-40"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setOptionsOpen(true)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-medium"
            >
              Aa · View
            </button>
            <button
              type="button"
              onClick={() => goTo(page + 1)}
              disabled={numPages > 0 && page >= numPages}
              aria-label="Next page"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card disabled:opacity-40"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-center text-[11px] text-muted-foreground">✓ Progress saves as you read</p>
        </div>
      ) : null}

      {isMobile && !controlsVisible ? (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 bg-black/10" aria-hidden="true">
            <div className="h-full bg-[#F2C744]" style={{ width: `${mobileProgress}%` }} />
          </div>
          <span
            className="pointer-events-none absolute inset-x-0 z-20 mx-auto w-fit rounded-full bg-black/80 px-2.5 py-1 text-xs font-medium text-white tabular-nums"
            style={{ bottom: "calc(env(safe-area-inset-bottom) + 0.75rem)" }}
          >
            {page} / {numPages || "–"}
          </span>
        </>
      ) : null}

      {goalReached ? (
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 flex justify-center px-4",
            isMobile ? "bottom-32" : "bottom-14",
          )}
        >
          <p className="flex items-center gap-2 rounded-full bg-green-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {ruleKind === "minutes"
              ? `${ruleAmount} minutes reached — goal achieved for today!`
              : `Done reading for today — ${ruleAmount} pages reached!`}
          </p>
        </div>
      ) : null}
      {!isMobile ? (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground" role="status">
          Page {page} of {numPages || "–"} · Progress is saved automatically as you read.
        </p>
      ) : null}

      {isMobile && optionsOpen ? (
        <ReaderOptionsSheet
          open={optionsOpen}
          onOpenChange={setOptionsOpen}
          prefs={prefs}
          onChange={updatePrefs}
          page={page}
          numPages={numPages}
          onJumpToPage={goTo}
          keepScreenOn={keepScreenOn}
          onKeepScreenOnChange={setKeepScreenOn}
          wakeLockSupported={wakeLockSupported}
        />
      ) : null}
    </div>
  );
}
