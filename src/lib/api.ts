/** Typed fetch helper. Every workspace endpoint resolves a live session server-side. */
import { sendsPrivacySignal } from "@/lib/platform-analytics-client";

export class WorkspaceHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Parsed response body when the server returned structured JSON. */
    public readonly payload?: unknown
  ) {
    super(message);
    this.name = "WorkspaceHttpError";
  }
}

interface ApiErrorPayload {
  error?: { code?: string; message?: string } | string;
  code?: string;
  message?: string;
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  if (!isReadRequest(init) && typeof navigator !== "undefined" && !navigator.onLine) {
    throw new WorkspaceHttpError(503, "OFFLINE", "Reconnect to make this change.");
  }
  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
      ...(init?.body && sendsPrivacySignal() ? { "X-Daymark-Usage": "off" } : {}),
    },
  });

  if (!response.ok) {
    let payload: ApiErrorPayload = {};
    try {
      payload = (await response.json()) as ApiErrorPayload;
    } catch {
      // Non-JSON errors still become a visible, structured UI error.
    }
    const nested = typeof payload.error === "object" ? payload.error : undefined;
    throw new WorkspaceHttpError(
      response.status,
      nested?.code ?? payload.code ?? "REQUEST_FAILED",
      nested?.message ??
        (typeof payload.error === "string" ? payload.error : undefined) ??
        payload.message ??
        `Request failed (${response.status}).`,
      payload
    );
  }

  return (await response.json()) as T;
}

function isReadRequest(init?: RequestInit) {
  return ["GET", "HEAD"].includes((init?.method ?? "GET").toUpperCase());
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    // Raw fetch failures ("Failed to fetch", "NetworkError…") mean the server
    // was unreachable — say that plainly instead of surfacing the browser string.
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(error.message)) {
      return "Could not reach the server. Check your connection and try again.";
    }
    return error.message;
  }
  return "Something went wrong. Please try again.";
}
