"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getBookFile } from "@/lib/reading/pdf-store";
import { cn } from "@/lib/utils";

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

function positionKey(bookId: string) {
  return `daymark-reading-pos:${bookId}`;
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
}: {
  bookId: string;
  title: string;
  storedCurrentPage: number;
  onProgress: (delta: ReaderProgressDelta) => void;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<{ numPages: number; getPage: (n: number) => Promise<unknown> } | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const furthestRef = useRef(1);
  const lastSentRef = useRef({ furthest: 1, seconds: 0 });
  const activeSecondsRef = useRef(0);
  const burstStartRef = useRef(1);
  const onProgressRef = useRef(onProgress);
  useEffect(() => {
    onProgressRef.current = onProgress;
  });

  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(() => Math.max(1, storedCurrentPage || 1));
  const [pageInput, setPageInput] = useState("");
  const [containerWidth, setContainerWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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
        lastSentRef.current = { furthest: furthestRef.current, seconds: 0 };
        setPage(resume);
        setPageInput(String(resume));
        setLoading(false);
      } catch {
        if (!cancelled) { setError("Could not open this PDF on this device."); setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
    // Load once per book; storedCurrentPage is only the resume fallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // Track container width for fit-to-width scaling.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setContainerWidth(el.clientWidth));
    observer.observe(el);
    setContainerWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const goTo = useCallback((next: number) => {
    setNumPages((total) => {
      const clamped = Math.max(1, Math.min(total || next, next));
      setPage(clamped);
      setPageInput(String(clamped));
      furthestRef.current = Math.max(furthestRef.current, clamped);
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
        const fitScale = containerWidth / base.width;
        const viewport = pdfPage.getViewport({ scale: fitScale * zoom });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = pdfPage.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (error) {
        if ((error as { name?: string })?.name !== "RenderingCancelledException") {
          if (!cancelled) setError("Could not render this page.");
        }
      }
    })();
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [page, numPages, containerWidth, zoom]);

  // Active-time tracking + periodic flush.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        activeSecondsRef.current += 1;
        if (activeSecondsRef.current % 30 === 0) flush();
      }
    }, 1000);
    const onHide = () => flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", onHide);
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
    onClose();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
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
        <Button variant="outline" size="sm" onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))} aria-label="Zoom in">+</Button>
        <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close reader">
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <div ref={containerRef} className="min-h-0 flex-1 overflow-auto bg-muted/40 p-3">
        {loading ? (
          <p className="text-sm text-muted-foreground" role="status">Loading PDF…</p>
        ) : error ? (
          <p className="text-sm text-destructive" role="alert">{error}</p>
        ) : (
          <div className="flex justify-center">
            <canvas ref={canvasRef} className={cn("rounded bg-white shadow")} aria-label={`Page ${page} of ${numPages}`} />
          </div>
        )}
      </div>
      <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground" role="status">
        Page {page} of {numPages || "–"} · Progress is saved automatically as you read.
      </p>
    </div>
  );
}
