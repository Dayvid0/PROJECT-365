"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { JournalEntry } from "@/domain/journal";
import { apiFetch, errorMessage } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export function useJournal(userId: string, opts?: { q?: string; tag?: string }) {
  const filter = JSON.stringify({ q: opts?.q ?? "", tag: opts?.tag ?? "" });
  const params = new URLSearchParams();
  if (opts?.q) params.set("q", opts.q);
  if (opts?.tag) params.set("tag", opts.tag);
  const qs = params.toString();
  return useQuery({
    queryKey: workspaceKeys.journal(userId, filter),
    queryFn: () => apiFetch<{ entries: JournalEntry[] }>(`/api/workspace/journal${qs ? `?${qs}` : ""}`, scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useCreateJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: { entryDate: string; title?: string | null; body: string; tags?: string[] }) =>
      apiFetch<{ entry: JournalEntry }>("/api/workspace/journal", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); toast.success("Journal entry saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useUpdateJournalEntry(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, ...patch }: { id: string; entryDate?: string; title?: string | null; body?: string; tags?: string[] }) =>
      apiFetch<{ entry: JournalEntry }>(`/api/workspace/journal/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); toast.success("Journal entry updated"); },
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

export function useImportWeeklyJournal(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (weekStart: string) => apiFetch<{ entry: JournalEntry }>("/api/workspace/journal/import-weekly", { method: "POST", body: JSON.stringify({ weekStart }) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.journalRoot(userId) }); toast.success("Weekly reflection imported"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
