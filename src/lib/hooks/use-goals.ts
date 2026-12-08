"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Goal } from "@/domain/goals";
import { apiFetch, errorMessage } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export function useGoals(userId: string) {
  return useQuery({ queryKey: workspaceKeys.goals(userId), queryFn: () => apiFetch<{ goals: Goal[] }>("/api/workspace/goals", scopedRequest(userId)), networkMode: "always" });
}
export function useCreateGoal(userId: string) {
  const qc = useQueryClient();
  return useMutation({ networkMode: "always", mutationFn: (input: Record<string, unknown>) => apiFetch<{ goal: Goal }>("/api/workspace/goals", { method: "POST", body: JSON.stringify(input) }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); toast.success("Goal created"); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useUpdateGoal(userId: string) {
  const qc = useQueryClient();
  return useMutation({ networkMode: "always", mutationFn: ({ id, ...patch }: { id: string } & Record<string, unknown>) => apiFetch<{ goal: Goal }>(`/api/workspace/goals/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); toast.success("Goal updated"); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useDeleteGoal(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => apiFetch<{ ok: boolean }>(`/api/workspace/goals/${encodeURIComponent(id)}`, { method: "DELETE" }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); toast.success("Goal deleted"); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useAddMilestone(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ goalId, title, dueDate }: { goalId: string; title: string; dueDate?: string | null }) => apiFetch(`/api/workspace/goals/${encodeURIComponent(goalId)}/milestones`, { method: "POST", body: JSON.stringify({ title, dueDate }) }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useToggleMilestone(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ goalId, milestoneId, completed }: { goalId: string; milestoneId: string; completed: boolean }) => apiFetch(`/api/workspace/goals/${encodeURIComponent(goalId)}/milestones/${encodeURIComponent(milestoneId)}`, { method: "PATCH", body: JSON.stringify({ completed }) }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useDeleteMilestone(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ goalId, milestoneId }: { goalId: string; milestoneId: string }) => apiFetch(`/api/workspace/goals/${encodeURIComponent(goalId)}/milestones/${encodeURIComponent(milestoneId)}`, { method: "DELETE" }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useAddGoalLink(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ goalId, ...input }: { goalId: string; entityType: string; entityId: string; label?: string | null }) => apiFetch(`/api/workspace/goals/${encodeURIComponent(goalId)}/links`, { method: "POST", body: JSON.stringify(input) }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); toast.success("Link added"); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useDeleteGoalLink(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ goalId, linkId }: { goalId: string; linkId: string }) => apiFetch(`/api/workspace/goals/${encodeURIComponent(goalId)}/links/${encodeURIComponent(linkId)}`, { method: "DELETE" }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); }, onError: (e) => toast.error(errorMessage(e)) });
}
export function useAddGoalProgress(userId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ goalId, ...input }: { goalId: string; value: number; note?: string | null; recordedOn: string }) => apiFetch(`/api/workspace/goals/${encodeURIComponent(goalId)}/progress`, { method: "POST", body: JSON.stringify(input) }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: workspaceKeys.goals(userId) }); toast.success("Progress logged"); }, onError: (e) => toast.error(errorMessage(e)) });
}
