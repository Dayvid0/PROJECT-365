"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { getBookCover, getBookCoverRecord, getBookFile, putBookCover } from "@/lib/reading/pdf-store";
import { downloadBookCover, uploadBookCoverToSync } from "@/lib/reading/pdf-sync";

export interface PdfPageLike {
  getViewport: (args: { scale: number }) => { width: number; height: number };
  render: (args: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> };
}

/** Fraction of pixels that are visibly not paper-white. */
function inkCoverage(ctx: CanvasRenderingContext2D, width: number, height: number): number {
  const data = ctx.getImageData(0, 0, width, height).data;
  let ink = 0;
  let counted = 0;
  for (let i = 0; i < data.length; i += 4) {
    counted += 1;
    if (data[i]! < 248 || data[i + 1]! < 248 || data[i + 2]! < 248) ink += 1;
  }
  return counted ? ink / counted : 0;
}

/**
 * Render a PDF cover to a small JPEG stored on-device. Picks the first
 * *content* page (owner, 2026-12-12): many PDFs open with a blank or
 * publisher-splash page, and page 1 alone produced blank "covers".
 * Falls back to page 1 when the opening pages are all near-blank.
 */
export async function renderPdfCover(doc: { getPage: (pageNumber: number) => Promise<PdfPageLike>; numPages?: number }): Promise<Blob | null> {
  try {
    const total = Math.max(1, doc.numPages ?? 1);
    // Highest ink coverage wins: a publisher splash (tiny logo) loses to a
    // real cover or title page even when both are mostly light.
    let chosen = 1;
    let bestCoverage = 0;
    for (let pageNumber = 1; pageNumber <= Math.min(3, total); pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 120 / base.width });
      const probe = document.createElement("canvas");
      probe.width = Math.max(1, Math.floor(viewport.width));
      probe.height = Math.max(1, Math.floor(viewport.height));
      const probeCtx = probe.getContext("2d");
      if (!probeCtx) break;
      probeCtx.fillStyle = "#ffffff";
      probeCtx.fillRect(0, 0, probe.width, probe.height);
      await page.render({ canvasContext: probeCtx, viewport }).promise;
      const coverage = inkCoverage(probeCtx, probe.width, probe.height);
      if (coverage > bestCoverage) {
        bestCoverage = coverage;
        chosen = pageNumber;
      }
    }
    if (bestCoverage <= 0.004) chosen = 1;
    const page = await doc.getPage(chosen);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 300 / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    await page.render({ canvasContext: ctx, viewport }).promise;
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  } catch {
    return null;
  }
}

/** True when a stored cover is essentially a blank page (regenerate it). */
async function isBlankCoverBlob(blob: Blob): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(blob);
    const width = 120;
    const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return inkCoverage(ctx, width, height) <= 0.004;
  } catch {
    return false;
  }
}

const COVER_UPDATED_EVENT = "ethos:book-cover-updated";
const coverInFlight = new Map<string, Promise<Blob | null>>();

export function notifyCoverUpdated(bookId: string) {
  window.dispatchEvent(new CustomEvent(COVER_UPDATED_EVENT, { detail: bookId }));
}

/**
 * Return the stored first-page cover for a book, generating and storing it
 * from the on-device PDF when missing (e.g. PDFs attached before covers
 * existed). Never falls back to stock imagery — a book without a PDF simply
 * has no cover blob.
 */
export async function ensureBookCover(bookId: string, opts?: { coverUploadedAt?: string | null }): Promise<Blob | null> {
  const stored = await getBookCover(bookId).catch(() => null);
  if (stored && !(await isBlankCoverBlob(stored))) return stored;
  const existing = coverInFlight.get(bookId);
  if (existing) return existing;
  const pending = (async (): Promise<Blob | null> => {
    try {
      // Prefer the synced cover from another device when the server has one.
      const record = await getBookCoverRecord(bookId).catch(() => null);
      if (opts?.coverUploadedAt && record?.syncedAt !== opts.coverUploadedAt) {
        const downloaded = await downloadBookCover(bookId).catch(() => null);
        if (downloaded && "blob" in downloaded) {
          await putBookCover(bookId, downloaded.blob, downloaded.uploadedAt).catch(() => {});
          notifyCoverUpdated(bookId);
          return downloaded.blob;
        }
      }
      const file = await getBookFile(bookId);
      if (!file) return null;
      const { GlobalWorkerOptions, getDocument } = await import("pdfjs-dist");
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const buffer = await file.blob.arrayBuffer();
      const doc = await getDocument({ data: buffer }).promise;
      const blob = await renderPdfCover(doc as unknown as { getPage: (pageNumber: number) => Promise<PdfPageLike> });
      if (blob) {
        await putBookCover(bookId, blob);
        notifyCoverUpdated(bookId);
        // Sync the generated cover so other devices show it without
        // re-rendering (best-effort; local cover already stored).
        void uploadBookCoverToSync(bookId, blob).catch(() => {});
      }
      return blob;
    } catch {
      return null;
    }
  })();
  coverInFlight.set(bookId, pending);
  try {
    return await pending;
  } finally {
    coverInFlight.delete(bookId);
  }
}

/** Object URL for a book's own cover: uploaded image URL, else the PDF's first page. */
export function useBookCoverUrl(bookId: string, coverImageUrl?: string | null, coverUploadedAt?: string | null): string | null {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  useEffect(() => {
    if (coverImageUrl) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    const load = () => {
      ensureBookCover(bookId, { coverUploadedAt }).then((blob) => {
        if (blob && !cancelled) {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = URL.createObjectURL(blob);
          setBlobUrl(objectUrl);
        }
      }).catch(() => {});
    };
    load();
    const onUpdated = (event: Event) => {
      if ((event as CustomEvent<string>).detail === bookId) load();
    };
    window.addEventListener(COVER_UPDATED_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(COVER_UPDATED_EVENT, onUpdated);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [bookId, coverImageUrl, coverUploadedAt]);
  return coverImageUrl ?? blobUrl;
}

const COVER_PALETTES = [
  "linear-gradient(150deg,#7a2230,#4d1220)",
  "linear-gradient(150deg,#1f4a5e,#122f3e)",
  "linear-gradient(150deg,#9a6a35,#6f4a22)",
  "linear-gradient(150deg,#46305e,#2b1d3e)",
  "linear-gradient(150deg,#20503c,#123324)",
  "linear-gradient(150deg,#5e3b22,#3c2413)",
];

function coverPalette(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  return COVER_PALETTES[hash % COVER_PALETTES.length] ?? "linear-gradient(150deg,#7a2230,#4d1220)";
}

/** Book front face: the real cover image when available, else a cloth-style generated cover (never stock photography). */
export function BookArt({
  bookId,
  coverImageUrl,
  coverUploadedAt,
  title,
  author,
  className,
}: {
  bookId: string;
  coverImageUrl?: string | null;
  coverUploadedAt?: string | null;
  title: string;
  author: string;
  className?: string;
}) {
  const url = useBookCoverUrl(bookId, coverImageUrl, coverUploadedAt);
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- the book's own PDF first page or uploaded cover
      <img src={url} alt={`Cover for ${title}`} className={cn("h-full w-full object-cover", className)} />
    );
  }
  return (
    <div
      className={cn("flex h-full w-full flex-col justify-between p-3 text-white", className)}
      style={{ background: coverPalette(title) }}
      aria-hidden="true"
    >
      <span className="text-[8px] font-semibold tracking-[0.22em] uppercase opacity-70">ETHOS · Reading room</span>
      <span className="font-[var(--font-newsreader)] text-base leading-snug font-medium">{title}</span>
      <span className="text-[9px] tracking-[0.14em] uppercase opacity-80">{author}</span>
    </div>
  );
}
