"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { currentFinanceMonth } from "@/domain/finance/calculations";
import type { FinanceBootstrap, FinanceImportPreview, FinancePeriod } from "@/domain/finance/types";
import type { FinanceImportCommitInput } from "@/domain/finance/validation";
import { apiFetch, errorMessage, WorkspaceHttpError } from "@/lib/api";
import { workspaceKeys } from "@/lib/query/query-keys";
import { scopedRequest } from "@/lib/hooks/use-workspace";

export function useFinance(
  userId: string,
  period: FinancePeriod = "monthly",
  month: string = currentFinanceMonth()
) {
  return useQuery({
    queryKey: workspaceKeys.finance(userId, period, month),
    queryFn: () =>
      apiFetch<FinanceBootstrap>(
        `/api/workspace/finance/bootstrap?period=${period}&month=${encodeURIComponent(month)}`, scopedRequest(userId)
      ),
    networkMode: "always",
    staleTime: 30_000,
  });
}

interface FinanceWrite {
  userId: string;
  resource: string;
  data: Record<string, unknown>;
  id?: string;
  /** Per-intent key for transaction creates; stable across retries of one submission. */
  idempotencyKey?: string;
}

function invalidateFinanceBalances(client: ReturnType<typeof useQueryClient>, userId: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: workspaceKeys.financeRoot(userId) }),
    client.invalidateQueries({ queryKey: ["workspace", userId, "overview"] }),
    client.invalidateQueries({ queryKey: workspaceKeys.insights(userId) }),
  ]);
}

function financeResourceChanged(client: ReturnType<typeof useQueryClient>, userId: string, resource: string) {
  return ["accounts", "transactions", "recurring"].includes(resource)
    ? invalidateFinanceBalances(client, userId)
    : client.invalidateQueries({ queryKey: workspaceKeys.financeRoot(userId) });
}

export function useFinanceWrite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, resource, data, id, idempotencyKey }: FinanceWrite) => {
      const path = `/api/workspace/finance/${resource}`;
      const result = await apiFetch<{ id: string; resource: string; warnings?: string[] }>(path, {
        method: id ? "PATCH" : "POST",
        headers: idempotencyKey && !id ? { "Idempotency-Key": idempotencyKey } : undefined,
        body: JSON.stringify({ resource, ...(id ? { id } : {}), data }),
      });
      await financeResourceChanged(queryClient, userId, resource);
      return result;
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useFinanceDelete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, resource, id }: { userId: string; resource: string; id: string }) => {
      const result = await apiFetch<{ deleted: true }>(
        `/api/workspace/finance/${resource}?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      await financeResourceChanged(queryClient, userId, resource);
      return result;
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useFinanceImport() {
  const queryClient = useQueryClient();
  const preview = useMutation({
    mutationFn: async (file: File) => {
      if (!navigator.onLine) throw new Error("Reconnect to import a workbook.");
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/workspace/finance/import/preview", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      if (!response.ok) {
        let message = "Could not read that workbook.";
        try {
          const payload = (await response.json()) as { error?: { message?: string } };
          message = payload.error?.message ?? message;
        } catch { /* keep the visible fallback */ }
        throw new WorkspaceHttpError(response.status, "IMPORT_FAILED", message);
      }
      return (await response.json()) as FinanceImportPreview;
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const commit = useMutation({
    mutationFn: async ({ userId, input }: { userId: string; input: FinanceImportCommitInput }) => {
      const result = await apiFetch<{ imported: number; batchId: string; suspectedDuplicates?: Array<{ row: number; type: string; amount: number; occurredOn: string | null; description: string; existingDescription: string }> }>(
        "/api/workspace/finance/import/commit",
        { method: "POST", body: JSON.stringify(input) }
      );
      await invalidateFinanceBalances(queryClient, userId);
      return result;
    },
    onSuccess: (result) => {
      toast.success(`${result.imported} rows imported.`);
      const suspected = result.suspectedDuplicates ?? [];
      if (suspected.length) {
        toast.warning(`${suspected.length} imported row(s) look like existing records — review the ledger if that was unexpected.`, { duration: 8000 });
      }
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return { preview, commit };
}

export function useFinancePreferences(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.financePreferences(userId),
    queryFn: () => apiFetch<{ preferences: { currency: string; startingBalance: number; currentBalanceAnchor: number; budgetAnchorDay: number | null } }>("/api/workspace/finance/preferences", scopedRequest(userId)),
    networkMode: "always",
    staleTime: 30_000,
  });
}

export function useUpdateFinancePreferences(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: { currency?: string; startingBalance?: number; currentBalanceAnchor?: number; budgetAnchorDay?: number | null }) =>
      apiFetch<{ preferences: unknown }>("/api/workspace/finance/preferences", { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: async () => {
      await invalidateFinanceBalances(queryClient, userId);
      toast.success("Finance preferences saved");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}


export function useFinancePaymentMethods(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.financePaymentMethods(userId),
    queryFn: () => apiFetch<{ paymentMethods: Array<{ id: string; name: string; type: string; details: string | null; isDefault: boolean; archivedAt: number | null }> }>("/api/workspace/finance/payment-methods", scopedRequest(userId)),
    networkMode: "always",
  });
}
export function useCreatePaymentMethod(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) => apiFetch<{ paymentMethod: unknown }>("/api/workspace/finance/payment-methods", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.financePaymentMethods(userId) }); toast.success("Payment method saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
export function useDeletePaymentMethod(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<{ ok: boolean }>(`/api/workspace/finance/payment-methods/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.financePaymentMethods(userId) }); toast.success("Payment method deleted"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useFinanceSubscriptions(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.financeSubscriptions(userId),
    queryFn: () => apiFetch<{ subscriptions: Array<{ id: string; name: string; amount: number; currency: string; cadence: string; nextDueDate: string; endDate: string | null; isActive: boolean; notes: string | null }> }>("/api/workspace/finance/subscriptions", scopedRequest(userId)),
    networkMode: "always",
  });
}
export function useCreateSubscription(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) => apiFetch<{ subscription: unknown }>("/api/workspace/finance/subscriptions", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: workspaceKeys.financeSubscriptions(userId) }), qc.invalidateQueries({ queryKey: workspaceKeys.financeRoot(userId) }), qc.invalidateQueries({ queryKey: ["workspace", userId, "overview"] })]); toast.success("Subscription saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
export function useUpdateSubscription(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiFetch<{ subscription: unknown }>(`/api/workspace/finance/subscriptions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: workspaceKeys.financeSubscriptions(userId) }),
        qc.invalidateQueries({ queryKey: workspaceKeys.financeRoot(userId) }),
        qc.invalidateQueries({ queryKey: ["workspace", userId, "overview"] }),
      ]);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useDeleteSubscription(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<{ ok: boolean }>(`/api/workspace/finance/subscriptions/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: workspaceKeys.financeSubscriptions(userId) }), qc.invalidateQueries({ queryKey: workspaceKeys.financeRoot(userId) }), qc.invalidateQueries({ queryKey: ["workspace", userId, "overview"] })]); toast.success("Subscription deleted"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useFinanceCalendar(userId: string, from: string, to: string) {
  return useQuery({
    queryKey: workspaceKeys.financeCalendar(userId, from, to),
    queryFn: () => apiFetch<{ from: string; to: string; days: Record<string, { expense: number; income: number; count: number }> }>(`/api/workspace/finance/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useFinanceSeed() {
  const queryClient = useQueryClient();
  return useMutation<{ seeded: boolean; rowCount: number }, Error, { userId: string }>({
    mutationFn: () =>
      apiFetch<{ seeded: boolean; rowCount: number }>("/api/workspace/finance/seed", { method: "POST" }),
    onSuccess: async (result, variables) => {
      await invalidateFinanceBalances(queryClient, variables.userId);
      toast.success(result.seeded ? "Workbook history loaded." : "Workbook history was already loaded.");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}
