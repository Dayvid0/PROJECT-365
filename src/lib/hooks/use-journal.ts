"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  JournalArchiveFilters,
  JournalArchiveResult,
  JournalEntry,
  JournalEntryDetails,
  JournalExcludedSealedLetter,
  JournalInsight,
  JournalLetterMetadata,
  JournalLockStatus,
  JournalPromptList,
  JournalSettings,
  JournalSettingsPatch,
  JournalTodaySnapshot,
  JournalYearSummary,
} from "@/domain/journal";
import type { CreateJournalEntryInput, UpdateJournalEntryInput } from "@/domain/validation";
import { apiFetch, errorMessage, WorkspaceHttpError } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export interface JournalLockResponse extends JournalLockStatus {
  status: JournalLockStatus;
  lock: JournalLockStatus;
}

export function useJournal(
  userId: string,
  opts?: { q?: string; tag?: string; enabled?: boolean },
) {
  const filter = JSON.stringify({ q: opts?.q ?? "", tag: opts?.tag ?? "" });
  const params = new URLSearchParams();
  if (opts?.q) params.set("q", opts.q);
  if (opts?.tag) params.set("tag", opts.tag);
  const qs = params.toString();
  return useQuery({
    queryKey: workspaceKeys.journal(userId, filter),
    queryFn: () => apiFetch<{ entries: JournalEntry[] }>(`/api/workspace/journal${qs ? `?${qs}` : ""}`, scopedRequest(userId)),
    networkMode: "always",
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: CreateJournalEntryInput) =>
      apiFetch<{ entry: JournalEntry }>("/api/workspace/journal", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); toast.success("Journal entry saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/**
 * Silent server draft autosave (composer draft sessions only).
 *
 * Hits the same POST endpoint with `isDraft: true`, but unlike
 * `useCreateJournalEntry` it never toasts: the composer renders its own live
 * status ("Saving…" / "Saved" / "Not saved") and a toast per debounce tick
 * would be noise. Journal queries are invalidated once, when the draft row is
 * first created, so the new draft becomes discoverable in the archive.
 */
export function useCreateJournalDraft(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: CreateJournalEntryInput) =>
      apiFetch<{ entry: JournalEntry }>("/api/workspace/journal", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); },
  });
}

/**
 * Silent server draft autosave for an existing draft entry (`isDraft: true`).
 *
 * No cache invalidation: autosave fires on every ~1s pause, and refetching the
 * summary/archive/insights on each tick would be wasteful. Explicit publish
 * still goes through `useUpdateJournalEntry`, which invalidates as before.
 */
export function useUpdateJournalDraft() {
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, ...patch }: { id: string } & UpdateJournalEntryInput) =>
      apiFetch<{ entry: JournalEntry }>(`/api/workspace/journal/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  });
}

export function useUpdateJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, ...patch }: { id: string } & UpdateJournalEntryInput) =>
      apiFetch<{ entry: JournalEntry }>(`/api/workspace/journal/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); toast.success("Journal entry updated"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useJournalLetters(userId: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: workspaceKeys.journalLetters(userId),
    queryFn: () =>
      apiFetch<{ sealed: JournalLetterMetadata[]; due: JournalLetterMetadata[] }>(
        "/api/workspace/journal/letters",
        scopedRequest(userId),
      ),
    networkMode: "always",
    enabled: opts?.enabled ?? true,
  });
}

export function useRescheduleJournalLetter(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, unlockAt }: { id: string; unlockAt: string }) =>
      apiFetch<{ letter: JournalLetterMetadata }>(
        `/api/workspace/journal/${encodeURIComponent(id)}/reschedule`,
        { method: "POST", body: JSON.stringify({ unlockAt }) },
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Letter rescheduled");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useDeleteJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (id: string) => apiFetch<{ ok: boolean }>(`/api/workspace/journal/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); toast.success("Journal entry deleted"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useHardDeleteJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (id: string) =>
      apiFetch<{ ok: boolean }>(`/api/workspace/journal/${encodeURIComponent(id)}?hard=1`, { method: "DELETE" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal entry permanently deleted");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useRestoreJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (id: string) =>
      apiFetch<{ entry: JournalEntry }>(`/api/workspace/journal/${encodeURIComponent(id)}/restore`, { method: "POST" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal entry restored");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export interface ImportWeeklyJournalInput {
  weekStart: string;
  snapshot?: string;
}

export interface ImportWeeklyJournalResult {
  entry: JournalEntry;
  alreadyImported: boolean;
}

export function useImportWeeklyJournal(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ImportWeeklyJournalInput | string) => {
      const payload = typeof input === "string" ? { weekStart: input } : input;
      return apiFetch<ImportWeeklyJournalResult>("/api/workspace/journal/import-weekly", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (result) => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success(
        result.alreadyImported
          ? "Weekly reflection already imported"
          : "Weekly reflection imported",
      );
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useJournalSummary(
  userId: string,
  year?: number,
  opts?: { enabled?: boolean },
) {
  const params = year !== undefined ? `?year=${encodeURIComponent(String(year))}` : "";
  return useQuery({
    queryKey: workspaceKeys.journalSummary(userId, year ?? "current"),
    queryFn: () =>
      apiFetch<{ summary: JournalYearSummary }>(
        `/api/workspace/journal/summary${params}`,
        scopedRequest(userId),
      ),
    select: (data) => data.summary,
    networkMode: "always",
    enabled: opts?.enabled ?? true,
  });
}

export function useJournalArchive(
  userId: string,
  filters: JournalArchiveFilters = {},
  opts?: { enabled?: boolean },
) {
  const params = new URLSearchParams();
  if (filters.month) params.set("month", filters.month);
  if (filters.date) params.set("date", filters.date);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.feelings?.length) params.set("feelings", filters.feelings.join(","));
  if (filters.tags?.length) params.set("tags", filters.tags.join(","));
  if (filters.influences?.length) params.set("influences", filters.influences.join(","));
  if (filters.starred !== undefined) params.set("starred", filters.starred ? "1" : "0");
  if (filters.includeLocked !== undefined) {
    params.set("includeLocked", filters.includeLocked ? "1" : "0");
  }
  if (filters.trash) params.set("trash", "1");
  if (filters.q) params.set("q", filters.q);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.cursor) params.set("cursor", filters.cursor);
  const qs = params.toString();
  return useQuery({
    queryKey: workspaceKeys.journalArchive(userId, qs || "all"),
    queryFn: () =>
      apiFetch<JournalArchiveResult>(
        `/api/workspace/journal/archive${qs ? `?${qs}` : ""}`,
        scopedRequest(userId),
      ),
    networkMode: "always",
    enabled: opts?.enabled ?? true,
  });
}

export function useJournalEntryDetails(
  userId: string,
  entryId: string | null,
  opts?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: workspaceKeys.journalEntryDetails(userId, entryId ?? "none"),
    queryFn: () =>
      apiFetch<JournalEntryDetails>(
        `/api/workspace/journal/${encodeURIComponent(entryId ?? "")}?details=1`,
        scopedRequest(userId),
      ),
    networkMode: "always",
    enabled: Boolean(entryId) && (opts?.enabled ?? true),
  });
}

export function useRestoreJournalVersion(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, versionId }: { id: string; versionId: string }) =>
      apiFetch<{ entry: JournalEntry }>(
        `/api/workspace/journal/${encodeURIComponent(id)}/versions`,
        { method: "POST", body: JSON.stringify({ versionId }) },
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal version restored");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useJournalTodaySnapshot(
  userId: string,
  date?: string,
  opts?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: workspaceKeys.journalTodaySnapshot(userId, date ?? "today"),
    queryFn: () =>
      apiFetch<{ snapshot: JournalTodaySnapshot }>(
        `/api/workspace/journal/today-snapshot${date ? `?date=${encodeURIComponent(date)}` : ""}`,
        scopedRequest(userId),
      ),
    select: (data) => data.snapshot,
    networkMode: "always",
    enabled: opts?.enabled ?? true,
  });
}

export function useJournalInsights(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.journalInsights(userId),
    queryFn: () =>
      apiFetch<{ insights: JournalInsight[] }>(
        "/api/workspace/journal/insights",
        scopedRequest(userId),
      ),
    select: (data) => data.insights,
    networkMode: "always",
  });
}

export function useDismissJournalInsight(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (insightId: string) =>
      apiFetch<{ ok: boolean; insightId: string; insights: JournalInsight[] }>(
        `/api/workspace/journal/insights?insightId=${encodeURIComponent(insightId)}`,
        { method: "DELETE" },
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalInsights(userId) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useJournalSettings(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.journalSettings(userId),
    queryFn: () =>
      apiFetch<{ settings: JournalSettings }>(
        "/api/workspace/journal/settings",
        scopedRequest(userId),
      ),
    select: (data) => data.settings,
    networkMode: "always",
  });
}

export function useUpdateJournalSettings(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (patch: JournalSettingsPatch) =>
      apiFetch<{ settings: JournalSettings }>("/api/workspace/journal/settings", {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal settings saved");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useJournalLockStatus(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.journalLock(userId),
    queryFn: () =>
      apiFetch<JournalLockResponse>(
        "/api/workspace/journal/lock",
        scopedRequest(userId),
      ),
    select: (data) => data.status,
    networkMode: "always",
  });
}

function patchJournalLockStatus(
  qc: QueryClient,
  userId: string,
  patch: Partial<JournalLockStatus>,
): void {
  qc.setQueryData<JournalLockResponse>(workspaceKeys.journalLock(userId), (current) => {
    if (!current) return current;
    const status: JournalLockStatus = { ...current.status, ...patch };
    return { ...current, ...status, status, lock: status };
  });
}

export function useUnlockJournal(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (pin: string) =>
      apiFetch<{ ok: true; lockTimeoutMinutes: number }>("/api/workspace/journal/lock", {
        method: "POST",
        body: JSON.stringify({ action: "unlock", pin }),
      }),
    onSuccess: () => {
      patchJournalLockStatus(qc, userId, {
        locked: false,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
      });
      void qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal unlocked");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useSetJournalPin(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: { pin: string; confirmPin?: string }) =>
      apiFetch<{ ok: true; hasPin: boolean; lockTimeoutMinutes: number }>(
        "/api/workspace/journal/lock",
        { method: "PUT", body: JSON.stringify({ action: "set", ...input }) },
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal PIN set");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useRemoveJournalPin(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: () =>
      apiFetch<{ ok: true; hasPin: false }>("/api/workspace/journal/lock", {
        method: "DELETE",
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal PIN removed");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useLockJournal(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: () =>
      apiFetch<{ ok: true; locked: boolean }>("/api/workspace/journal/lock", {
        method: "POST",
        body: JSON.stringify({ action: "lock" }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal locked");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useRecoverJournalPin(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: { password: string; confirm: boolean }) =>
      apiFetch<{ ok: true; recovered: boolean; hasPin: false }>(
        "/api/workspace/journal/lock",
        { method: "POST", body: JSON.stringify({ action: "recover", ...input }) },
      ),
    onSuccess: () => {
      patchJournalLockStatus(qc, userId, {
        hasPin: false,
        locked: false,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
      });
      void qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
      toast.success("Journal PIN removed");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useJournalPrompts(userId: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: workspaceKeys.journalPrompts(userId),
    queryFn: () =>
      apiFetch<JournalPromptList>(
        "/api/workspace/journal/prompts",
        scopedRequest(userId),
      ),
    networkMode: "always",
    ...options,
  });
}

export function useTogglePinJournalPrompt(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (promptId: string) =>
      apiFetch<JournalPromptList>("/api/workspace/journal/prompts", {
        method: "POST",
        body: JSON.stringify({ promptId }),
      }),
    onSuccess: async (list) => {
      qc.setQueryData(workspaceKeys.journalPrompts(userId), list);
      await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useExportJournal(userId: string) {
  return useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const response = await fetch(
        "/api/workspace/journal/export",
        scopedRequest(userId),
      );
      if (!response.ok) {
        let payload: {
          error?: { code?: string; message?: string } | string;
          code?: string;
          message?: string;
        } = {};
        try {
          payload = (await response.json()) as typeof payload;
        } catch {
          // Non-JSON export errors keep the fallback message below.
        }
        const nested = typeof payload.error === "object" ? payload.error : undefined;
        const code = nested?.code ?? payload.code ?? "EXPORT_FAILED";
        const message =
          nested?.message ??
          (typeof payload.error === "string" ? payload.error : undefined) ??
          payload.message ??
          `Export failed (${response.status}).`;
        throw new WorkspaceHttpError(response.status, code, message);
      }
      const content = await response.text();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const lockedCountHeader = response.headers.get("X-Journal-Excluded-Locked-Count");
      const parsedLockedCount = Number.parseInt(lockedCountHeader ?? "", 10);
      let excludedSealedLetters: JournalExcludedSealedLetter[] = [];
      const sealedHeader = response.headers.get("X-Journal-Excluded-Sealed-Letters");
      if (sealedHeader) {
        try {
          const parsed: unknown = JSON.parse(decodeURIComponent(sealedHeader));
          if (Array.isArray(parsed)) {
            excludedSealedLetters = parsed as JournalExcludedSealedLetter[];
          }
        } catch {
          // Malformed metadata headers leave the excluded list empty.
        }
      }
      return {
        content,
        filename: match?.[1] ?? "ethos-journal.md",
        excludedLockedCount: Number.isFinite(parsedLockedCount) ? parsedLockedCount : 0,
        excludedSealedLetters,
      };
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
