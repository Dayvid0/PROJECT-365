"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Task, TaskRecurrenceRule } from "@/domain/tasks";
import type {
  CreateTaskInput,
  CreateTaskRecurrenceRuleInput,
  UpdateTaskInput,
  UpdateTaskRecurrenceRuleInput,
} from "@/domain/validation";
import { apiFetch, errorMessage } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

export interface TaskListFilters {
  status?: "pending" | "in_progress" | "completed" | "cancelled" | "all";
  from?: string;
  to?: string;
  due?: "overdue" | "today" | "upcoming";
  scheduled?: "yes" | "no";
  parentId?: string;
  tag?: string;
  q?: string;
  includeArchived?: "0" | "1";
  limit?: number;
  cursor?: string;
}

interface TaskListResponse {
  tasks: Task[];
  nextCursor: string | null;
}

function filterHash(filters: TaskListFilters): string {
  return JSON.stringify(filters);
}

function buildTasksPath(filters: TaskListFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return `/api/workspace/tasks${query ? `?${query}` : ""}`;
}

async function invalidateTaskViews(queryClient: ReturnType<typeof useQueryClient>, userId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: workspaceKeys.tasksRoot(userId) }),
    queryClient.invalidateQueries({ queryKey: ["workspace", userId, "planner"] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", userId, "overview"] }),
  ]);
}

export function useTasks(userId: string, filters: TaskListFilters = {}) {
  return useQuery({
    queryKey: workspaceKeys.tasks(userId, filterHash(filters)),
    queryFn: () => apiFetch<TaskListResponse>(buildTasksPath(filters), scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useTask(userId: string, taskId: string | null) {
  return useQuery({
    queryKey: workspaceKeys.task(userId, taskId ?? ""),
    queryFn: () => apiFetch<{ task: Task }>(`/api/workspace/tasks/${encodeURIComponent(taskId!)}`, scopedRequest(userId)),
    enabled: Boolean(taskId),
    networkMode: "always",
  });
}

export function useCreateTask(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) =>
      apiFetch<{ task: Task }>("/api/workspace/tasks", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      await invalidateTaskViews(queryClient, userId);
      toast.success("Task created");
    },
    onError: (error) => toast.error("Could not create task", { description: errorMessage(error) }),
  });
}

export function useUpdateTask(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, ...patch }: UpdateTaskInput & { taskId: string }) =>
      apiFetch<{ task: Task }>(`/api/workspace/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: async (_data, variables) => {
      await invalidateTaskViews(queryClient, userId);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.task(userId, variables.taskId) });
    },
    onError: (error) => toast.error("Could not update task", { description: errorMessage(error) }),
  });
}

export function useArchiveTask(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) =>
      apiFetch<{ task: Task }>(`/api/workspace/tasks/${encodeURIComponent(taskId)}`, {
        method: "DELETE",
      }),
    onSuccess: async (_data, taskId) => {
      await invalidateTaskViews(queryClient, userId);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.task(userId, taskId) });
      toast.success("Task archived");
    },
    onError: (error) => toast.error("Could not archive task", { description: errorMessage(error) }),
  });
}

export function useRecurrenceRules(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.recurrenceRules(userId),
    queryFn: () => apiFetch<{ rules: TaskRecurrenceRule[] }>("/api/workspace/task-recurrence-rules", scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useCreateRecurrenceRule(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskRecurrenceRuleInput) =>
      apiFetch<{ rule: TaskRecurrenceRule; created: number }>("/api/workspace/task-recurrence-rules", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspaceKeys.recurrenceRules(userId) }),
        invalidateTaskViews(queryClient, userId),
      ]);
      toast.success("Recurring task created");
    },
    onError: (error) => toast.error("Could not create recurring task", { description: errorMessage(error) }),
  });
}

export function useUpdateRecurrenceRule(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ruleId, ...patch }: UpdateTaskRecurrenceRuleInput & { ruleId: string }) =>
      apiFetch<{ rule: TaskRecurrenceRule; created: number; deletedFutureOccurrences: number }>(
        `/api/workspace/task-recurrence-rules/${encodeURIComponent(ruleId)}`,
        { method: "PATCH", body: JSON.stringify(patch) }
      ),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspaceKeys.recurrenceRules(userId) }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.recurrenceRule(userId, variables.ruleId) }),
        invalidateTaskViews(queryClient, userId),
      ]);
      toast.success("Recurrence updated");
    },
    onError: (error) => toast.error("Could not update recurrence", { description: errorMessage(error) }),
  });
}

export function useEndRecurrenceRule(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ruleId: string) =>
      apiFetch<{ rule: TaskRecurrenceRule; deletedFutureOccurrences: number }>(
        `/api/workspace/task-recurrence-rules/${encodeURIComponent(ruleId)}`,
        { method: "DELETE" }
      ),
    onSuccess: async (_data, ruleId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspaceKeys.recurrenceRules(userId) }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.recurrenceRule(userId, ruleId) }),
        invalidateTaskViews(queryClient, userId),
      ]);
      toast.success("Recurrence ended");
    },
    onError: (error) => toast.error("Could not end recurrence", { description: errorMessage(error) }),
  });
}
