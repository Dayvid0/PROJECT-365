import { apiFetch, WorkspaceHttpError } from "@/lib/api";

/**
 * Cross-device PDF sync client. The on-device IndexedDB copy (pdf-store) stays
 * the fast/offline source; these helpers move the same file to/from private
 * object storage via short-lived presigned URLs. Every failure is definitive:
 * local reading never depends on sync succeeding.
 */

export type PdfSyncResult =
  | { ok: true; uploadedAt: string | null }
  | { ok: false; reason: string; unconfigured: boolean };

function failure(error: unknown): PdfSyncResult {
  if (error instanceof WorkspaceHttpError) {
    return {
      ok: false,
      reason: error.message,
      unconfigured: error.status === 503,
    };
  }
  return { ok: false, reason: error instanceof Error ? error.message : "Unknown sync error.", unconfigured: false };
}

export async function uploadBookPdfToSync(bookId: string, file: Blob): Promise<PdfSyncResult> {
  try {
    const { url } = await apiFetch<{ url: string }>(
      `/api/workspace/reading/books/${encodeURIComponent(bookId)}/pdf/sign-upload`,
      { method: "POST", body: JSON.stringify({ sizeBytes: file.size }) },
    );
    const put = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/pdf" },
      body: file,
    });
    if (!put.ok) {
      return { ok: false, reason: `Storage upload failed (${put.status}).`, unconfigured: false };
    }
    const { book } = await apiFetch<{ book: { pdfUploadedAt: string | null } }>(
      `/api/workspace/reading/books/${encodeURIComponent(bookId)}/pdf/complete`,
      { method: "POST", body: JSON.stringify({ sizeBytes: file.size }) },
    );
    return { ok: true, uploadedAt: book.pdfUploadedAt };
  } catch (error) {
    return failure(error);
  }
}

export async function downloadBookPdf(
  bookId: string,
): Promise<{ blob: Blob; uploadedAt: string | null } | PdfSyncResult> {
  try {
    const { url, uploadedAt } = await apiFetch<{ url: string; uploadedAt: string | null }>(
      `/api/workspace/reading/books/${encodeURIComponent(bookId)}/pdf/download-url`,
    );
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, reason: `PDF download failed (${res.status}).`, unconfigured: false };
    }
    const blob = await res.blob();
    return { blob, uploadedAt };
  } catch (error) {
    return failure(error);
  }
}

export type CoverSyncResult =
  | { ok: true; uploadedAt: string | null }
  | { ok: false; reason: string; unconfigured: boolean };

export async function uploadBookCoverToSync(bookId: string, file: Blob): Promise<CoverSyncResult> {
  const contentType = file.type || "image/jpeg";
  try {
    const { url } = await apiFetch<{ url: string }>(
      `/api/workspace/reading/books/${encodeURIComponent(bookId)}/cover/sign-upload`,
      { method: "POST", body: JSON.stringify({ sizeBytes: file.size, contentType }) },
    );
    const put = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: file,
    });
    if (!put.ok) {
      return { ok: false, reason: `Cover upload failed (${put.status}).`, unconfigured: false };
    }
    const { book } = await apiFetch<{ book: { coverUploadedAt: string | null } }>(
      `/api/workspace/reading/books/${encodeURIComponent(bookId)}/cover/complete`,
      { method: "POST", body: JSON.stringify({ sizeBytes: file.size, contentType }) },
    );
    return { ok: true, uploadedAt: book.coverUploadedAt };
  } catch (error) {
    return failure(error);
  }
}

export async function downloadBookCover(
  bookId: string,
): Promise<{ blob: Blob; uploadedAt: string | null } | PdfSyncResult> {
  try {
    const { url, uploadedAt } = await apiFetch<{ url: string; uploadedAt: string | null }>(
      `/api/workspace/reading/books/${encodeURIComponent(bookId)}/cover/download-url`,
    );
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, reason: `Cover download failed (${res.status}).`, unconfigured: false };
    }
    const blob = await res.blob();
    return { blob, uploadedAt };
  } catch (error) {
    return failure(error);
  }
}
