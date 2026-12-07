"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PlannerProjection, CalendarEvent } from "@/domain/planner";
import type { CreateCalendarEventInput, UpdateCalendarEventInput } from "@/domain/validation";
import { apiFetch, errorMessage } from "@/lib/api";
import { scopedRequest } from "@/lib/hooks/use-workspace";
import { workspaceKeys } from "@/lib/query/query-keys";

async function invalidatePlannerViews(queryClient: ReturnType<typeof useQueryClient>, userId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["workspace", userId, "planner"] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", userId, "overview"] }),
    queryClient.invalidateQueries({ queryKey: workspaceKeys.eventsRoot(userId) }),
  ]);
}

export function usePlannerRange(userId: string, from: string, to: string, view: "month" | "week" | "day", includeHabits = true) {
  return useQuery({
    queryKey: workspaceKeys.planner(userId, from, to, `${view}:${includeHabits ? 1 : 0}`),
    queryFn: () => apiFetch<PlannerProjection>(`/api/workspace/planner?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&view=${view}&includeHabits=${includeHabits ? "1" : "0"}`, scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useCreateEvent(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCalendarEventInput) => apiFetch<{ event: CalendarEvent }>("/api/workspace/events", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await invalidatePlannerViews(queryClient, userId); toast.success("Event created"); },
    onError: (error) => toast.error("Could not create event", { description: errorMessage(error) }),
  });
}

export function useUpdateEvent(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, ...patch }: UpdateCalendarEventInput & { eventId: string }) =>
      apiFetch<{ event: CalendarEvent }>(`/api/workspace/events/${encodeURIComponent(eventId)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: async () => { await invalidatePlannerViews(queryClient, userId); toast.success("Event updated"); },
    onError: (error) => toast.error("Could not update event", { description: errorMessage(error) }),
  });
}

export function useArchiveEvent(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) => apiFetch<{ event: CalendarEvent }>(`/api/workspace/events/${encodeURIComponent(eventId)}`, { method: "DELETE" }),
    onSuccess: async () => { await invalidatePlannerViews(queryClient, userId); toast.success("Event archived"); },
    onError: (error) => toast.error("Could not archive event", { description: errorMessage(error) }),
  });
}
