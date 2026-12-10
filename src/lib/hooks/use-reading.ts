"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { ReadingBookDetail, ReadingNote } from "@/domain/types";
import type {
  ReadingBookInput,
  ReadingBookPatchInput,
  ReadingNoteInput,
  ReadingSessionUpsertInput,
} from "@/domain/validation";
import { workspaceKeys } from "@/lib/query/query-keys";

export function useReadingBooks(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.readingBooks(userId),
    queryFn: () => apiFetch<{ books: ReadingBookDetail[] }>("/api/workspace/reading/books"),
    enabled: Boolean(userId),
    staleTime: 30_000,
  });
}

export function useCreateReadingBook(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ReadingBookInput) =>
      apiFetch<{ book: ReadingBookDetail }>("/api/workspace/reading/books", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.readingBooks(userId) });
    },
  });
}

export function useUpdateReadingBook(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bookId, patch }: { bookId: string; patch: ReadingBookPatchInput }) =>
      apiFetch<{ book: ReadingBookDetail }>(`/api/workspace/reading/books/${encodeURIComponent(bookId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.readingBooks(userId) });
    },
  });
}

export function useUpsertReadingSession(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ReadingSessionUpsertInput) =>
      apiFetch<{ book: ReadingBookDetail }>("/api/workspace/reading/sessions", {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.readingBooks(userId) });
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.userRoot(userId) });
    },
  });
}

export function useDeleteReadingBook(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bookId: string) =>
      apiFetch<{ deleted: boolean }>(`/api/workspace/reading/books/${encodeURIComponent(bookId)}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.readingBooks(userId) });
    },
  });
}

export function useDeleteReadingSession(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bookId, date }: { bookId: string; date: string }) =>
      apiFetch<{ book: ReadingBookDetail }>(
        `/api/workspace/reading/sessions?bookId=${encodeURIComponent(bookId)}&date=${encodeURIComponent(date)}`,
        { method: "DELETE" }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.readingBooks(userId) });
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.userRoot(userId) });
    },
  });
}

export function useCreateReadingNote(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ReadingNoteInput) =>
      apiFetch<{ note: ReadingNote }>("/api/workspace/reading/notes", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.readingBooks(userId) });
    },
  });
}
