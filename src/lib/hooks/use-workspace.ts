"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { dedupeLogs, logKey } from "@/domain/calculations";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import type {
  AnalyticsRangeData,
  BootstrapData,
  Habit,
  HabitLog,
  HabitLogEdit,
  HabitReminder,
  MonthlySnapshot,
  ResolveSummaryEntry,
  ScheduleException,
  UpsertLogResult,
  UserProfile,
  WeekStart,
} from "@/domain/types";
import type { WorkspaceBackupInput } from "@/domain/backup";
import type { EarnedAchievementNotice } from "@/domain/achievements";
import type {
  CreateHabitInput,
  CreateScheduleVersionInput,
  HabitReminderInput,
  PreferencesPatchSchemaType,
  ProfilePatchInput,
  ScheduleExceptionInput,
  UpdateHabitInput,
} from "@/domain/validation";
import { apiFetch, errorMessage, WorkspaceHttpError } from "@/lib/api";
import { postUpdatedLogsToServiceWorker } from "@/lib/offline-log-cache";
import { workspaceKeys } from "@/lib/query/query-keys";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { usePendingCheckIns, useWorkspaceUIStore } from "@/stores/workspace-ui-store";

export interface LogsResponse {
  logs: HabitLog[];
}

interface SnapshotResponse {
  snapshot: MonthlySnapshot;
}

export interface UpsertVariables {
  month: string;
  updates: { edit: HabitLogEdit; log: HabitLog }[];
}

export function useBootstrap(userId: string) {
  return useQuery({
    queryKey: workspaceKeys.bootstrap(userId),
    queryFn: () => apiFetch<BootstrapData>("/api/workspace/bootstrap", scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useHabits(userId: string) {
  const query = useBootstrap(userId);
  return {
    user: query.data?.user,
    habits: query.data?.habits ?? [],
    schedules: query.data?.schedules ?? [],
    exceptions: query.data?.exceptions ?? [],
    reminders: query.data?.reminders ?? [],
    isLoading: query.isLoading,
    isError: query.isError && !query.data,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useLogs(userId: string, month: string, enabled = true) {
  const pending = usePendingCheckIns(userId);
  const query = useQuery({
    queryKey: workspaceKeys.logs(userId, month),
    queryFn: () =>
      apiFetch<LogsResponse>(`/api/workspace/logs?month=${encodeURIComponent(month)}`, scopedRequest(userId)),
    networkMode: "always",
    // Callers with a not-yet-resolved local date must not fetch an empty month.
    enabled,
  });
  return {
    logs: dedupeLogs([...(query.data?.logs ?? []), ...pending
      .map(({ log }) => log).filter(({ date }) => date.startsWith(month))], userId),
    isLoading: query.isLoading,
    isError: query.isError && !query.data,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useSnapshot(userId: string, month: string) {
  return useQuery({
    queryKey: workspaceKeys.snapshot(userId, month),
    queryFn: () =>
      apiFetch<SnapshotResponse>(
        `/api/workspace/snapshots/${encodeURIComponent(month)}`, scopedRequest(userId)
      ),
    networkMode: "always",
    select: (data) => data.snapshot,
  });
}

export function useAnalytics(userId: string, months = 12) {
  return useQuery({
    queryKey: workspaceKeys.analytics(userId, months),
    queryFn: () =>
      apiFetch<AnalyticsRangeData>(`/api/workspace/analytics?months=${months}`, scopedRequest(userId)),
    networkMode: "always",
  });
}

export function useOnlineStatus() {
  return useWorkspaceUIStore((state) => state.isOnline);
}

export function scopedRequest(userId: string): RequestInit {
  return { cache: "no-store", headers: { [WORKSPACE_SCOPE_HEADER]: userId } };
}

export function writeCheckIns(userId: string, logs: HabitLogEdit[]) {
  return apiFetch<{
    saved: number;
    results?: UpsertLogResult[];
    resolve?: ResolveSummaryEntry[];
    achievements?: EarnedAchievementNotice[];
  }>("/api/workspace/logs", {
    ...scopedRequest(userId), method: "PUT", body: JSON.stringify(logs),
  });
}

/**
 * RESOLVE feedback only ever renders what the server confirmed. Awarded days
 * get a "+N RESOLVE" toast; already-rewarded and ineligible results stay
 * silent, and reversals are deliberately silent in Phase 1.
 */
function notifyResolveAwarded(entries: ResolveSummaryEntry[] | undefined) {
  const awarded = entries?.filter((entry) => entry.outcome === "awarded" && entry.amount > 0) ?? [];
  if (!awarded.length) return;
  const total = awarded.reduce((sum, entry) => sum + entry.amount, 0);
  const description = awarded.length === 1
    ? `${awarded[0]!.habitName} completed.`
    : `${awarded.length} habits completed.`;
  toast.success(`+${total} RESOLVE`, { description });
}

/**
 * Milestone feedback only ever renders what the server confirmed. A newly
 * recorded achievement gets its own celebration and toast, in addition to the
 * habit completion reward.
 */
function notifyAchievementsEarned(notices: EarnedAchievementNotice[] | undefined) {
  for (const notice of notices ?? []) {
    toast.success(`${notice.name} unlocked`, {
      description: `${notice.habitName} reached a new milestone.`,
    });
    celebrateCompletion({ emoji: "🏆", label: `${notice.name} — ${notice.habitName}` });
  }
}

/**
 * Attaches the last server-confirmed version (from the logs cache) as
 * baseVersion so stale writes are reported as outcomes instead of silently
 * overwriting newer data. Entries without a cached version send none and
 * fall back to the server's timestamp comparison.
 */
function withBaseVersions(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  month: string,
  updates: UpsertVariables["updates"]
): UpsertVariables["updates"] {
  const cached = queryClient.getQueryData<LogsResponse>(workspaceKeys.logs(userId, month))?.logs ?? [];
  if (!cached.length) return updates;
  const versionByKey = new Map(cached.map((log) => [logKey(log), log.version]));
  return updates.map(({ edit, log }) => {
    if (edit.baseVersion !== undefined) return { edit, log };
    const known = versionByKey.get(logKey(edit)) ?? log.version;
    return known === undefined ? { edit, log } : { edit: { ...edit, baseVersion: known }, log };
  });
}

export function useCreateHabit(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateHabitInput) =>
      apiFetch<{ habit: Habit }>("/api/workspace/habits", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      toast.success("Habit created");
    },
    onError: (error) => toast.error("Could not create habit", { description: errorMessage(error) }),
  });
}

export function useUpdateHabit(userId: string, options?: { notify?: boolean }) {
  const queryClient = useQueryClient();
  const notify = options?.notify ?? true;
  return useMutation({
    mutationFn: (input: UpdateHabitInput & { habitId: string }) => {
      const { habitId, ...patch } = input;
      return apiFetch<{ habit: Habit }>(`/api/workspace/habits/${encodeURIComponent(habitId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      const previous = queryClient.getQueryData<BootstrapData>(workspaceKeys.bootstrap(userId));
      queryClient.setQueryData<BootstrapData>(workspaceKeys.bootstrap(userId), (current) =>
        current
          ? {
              ...current,
              habits: current.habits.map((habit) =>
                habit.id === input.habitId ? { ...habit, ...input, id: habit.id } : habit
              ),
            }
          : current
      );
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(workspaceKeys.bootstrap(userId), context.previous);
      }
      if (notify) {
        toast.error("Could not update habit", { description: errorMessage(error) });
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      if (notify) {
        toast.success("Habit updated");
      }
    },
  });
}

/**
 * Optimistic check-ins. Only transport failures are queued; server rejections
 * are rolled back and never retried under a different account.
 */
export function useUpsertLogs(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ month, updates: rawUpdates }: UpsertVariables) => {
      const state = useWorkspaceUIStore.getState();
      if (state.userId !== userId || state.flushPaused) throw new Error("Reload ETHOS to save to this workspace.");
      const updates = withBaseVersions(queryClient, userId, month, rawUpdates);
      if (!state.pendingLogs.length) {
        try {
          const { results, resolve, achievements } = await writeCheckIns(userId, updates.map(({ edit }) => edit));
          return { queued: false, results, resolve, achievements };
        } catch (error) {
          if (!(error instanceof TypeError || (error instanceof WorkspaceHttpError && error.code === "OFFLINE"))) throw error;
        }
      }
      if (!state.enqueueLogs(userId, updates)) throw new Error("This device could not store the check-in. Reconnect and try again.");
      return { queued: true, results: undefined, resolve: undefined, achievements: undefined };
    },
    onMutate: async ({ month, updates }) => {
      const key = workspaceKeys.logs(userId, month);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<LogsResponse>(key);
      queryClient.setQueryData<LogsResponse>(key, {
        logs: dedupeLogs([...(previous?.logs ?? []), ...updates.map(({ log }) => log)], userId),
      });
      return { previous, month };
    },
    onError: (error, { month, updates }, context) => {
      const previous = context?.previous?.logs ?? [];
      queryClient.setQueryData<LogsResponse>(workspaceKeys.logs(userId, month), (current) => {
        const rejected = new Set(updates.map(({ log }) => `${log.date}/${log.habitId}/${log.occurrence ?? 1}/${log.updatedAt}`));
        return { logs: dedupeLogs([...previous, ...(current?.logs ?? []).filter((log) =>
          !rejected.has(`${log.date}/${log.habitId}/${log.occurrence ?? 1}/${log.updatedAt}`))], userId) };
      });
      toast.error("Could not save check-in", { description: errorMessage(error) });
    },
    onSuccess: async ({ queued, results, resolve, achievements }, variables, context) => {
      if (queued) {
        toast.success("Check-in saved on this device", { description: "It will sync when ETHOS reconnects." });
        return;
      }
      notifyResolveAwarded(resolve);
      notifyAchievementsEarned(achievements);
      if (results?.some((result) => result.outcome === "stale")) {
        toast.info("Updated from another device");
      }
      const confirmed = results?.flatMap((result) => result.log ? [result.log] : []) ?? [];
      const hasCompleteResults = Boolean(
        results?.length && confirmed.length === results.length && context?.previous
      );
      if (hasCompleteResults) {
        const byMonth = new Map<string, HabitLog[]>();
        for (const log of confirmed) {
          const month = log.date.slice(0, 7);
          byMonth.set(month, [...(byMonth.get(month) ?? []), log]);
        }
        for (const [month, monthLogs] of byMonth) {
          queryClient.setQueryData<LogsResponse>(workspaceKeys.logs(userId, month), (current) => ({
            logs: dedupeLogs([...(current?.logs ?? []), ...monthLogs], userId),
          }));
        }
      } else {
        // Older servers/mocks may omit result rows; fall back to a read so the
        // month cache is never left optimistic-only or partial.
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.logs(userId, variables.month) });
      }
      if (confirmed.length) void postUpdatedLogsToServiceWorker(userId, confirmed);
      // Check-ins affect the monthly snapshot for the edited month(s) and the
      // analytics range. Bootstrap carries no log data, so refetching it here
      // only adds load without changing anything visible.
      const affectedMonths = new Set([
        variables.month,
        ...confirmed.map((log) => log.date.slice(0, 7)),
      ]);
      for (const month of affectedMonths) {
        void queryClient.invalidateQueries({
          queryKey: workspaceKeys.snapshot(userId, month),
        });
      }
      void queryClient.invalidateQueries({
        queryKey: workspaceKeys.analytics(userId, 12),
      });
      void queryClient.invalidateQueries({
        queryKey: workspaceKeys.achievements(userId),
      });
    },
  });
}

export interface DeleteLogVariables {
  month: string;
  habitId: string;
  date: string;
  occurrence?: number;
}

function assertCheckInsSynced(userId: string, habitId: string, date: string) {
  const state = useWorkspaceUIStore.getState();
  if (state.userId !== userId || state.flushPaused) throw new Error("Reload ETHOS to change this workspace.");
  if (state.pendingLogs.some(({ log }) => log.habitId === habitId && log.date === date)) {
    throw new Error("Wait for the check-ins for this day to sync, then try again.");
  }
}

export function useDeleteLog(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ habitId, date, occurrence }: DeleteLogVariables) => {
      assertCheckInsSynced(userId, habitId, date);
      return apiFetch<{ deleted: boolean; resolve?: ResolveSummaryEntry[] }>(
        `/api/workspace/logs?habitId=${encodeURIComponent(habitId)}&date=${encodeURIComponent(date)}&occurrence=${occurrence ?? 1}`,
        { ...scopedRequest(userId), method: "DELETE" }
      );
    },
    // Reversals are intentionally silent in Phase 1 (no points toast).
    onSuccess: async (_result, variables) => {
      const { month, habitId, date, occurrence = 1 } = variables;
      const key = workspaceKeys.logs(userId, month);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<LogsResponse>(key, (data) => data && {
        logs: data.logs.filter((log) => !(log.habitId === habitId && log.date === date && (log.occurrence ?? 1) === occurrence)),
      });
      void queryClient.invalidateQueries({
        queryKey: workspaceKeys.snapshot(userId, month),
      });
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.analytics(userId, 12) });
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.achievements(userId) });
      toast.success("Check-in removed");
      await queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (error) => toast.error("Could not remove check-in", { description: errorMessage(error) }),
  });
}

export interface UpsertReminderVariables {
  habitId: string;
  reminder: HabitReminderInput;
}

export function useUpsertReminder(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ habitId, reminder }: UpsertReminderVariables) => {
      return apiFetch<{ reminder: HabitReminder }>("/api/workspace/reminders", {
        method: "PUT",
        body: JSON.stringify({ habitId, reminder }),
      });
    },
    onSuccess: ({ reminder }) => {
      queryClient.setQueryData<BootstrapData>(workspaceKeys.bootstrap(userId), (current) =>
        current ? { ...current, reminders: [...current.reminders.filter((entry) => entry.habitId !== reminder.habitId), reminder] } : current
      );
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      toast.success("Reminder saved");
    },
    onError: (error) => toast.error("Could not save reminder", { description: errorMessage(error) }),
  });
}

export function useRestoreBackup(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (backup: WorkspaceBackupInput) =>
      apiFetch<{ restored: boolean }>("/api/workspace/import", {
        method: "POST",
        body: JSON.stringify(backup),
      }),
    // Held until onSettled so a reconnect cannot flush stale habit ids mid-restore.
    onMutate: () => useWorkspaceUIStore.getState().setFlushPaused(userId, true),
    onSuccess: async () => {
      // Queued logs carry old habit ids; after a restore those ids no longer exist.
      useWorkspaceUIStore.getState().clearPending(userId);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.userRoot(userId) });
      toast.success("Backup restored");
    },
    onError: (error) => toast.error("Could not restore backup", { description: errorMessage(error) }),
    onSettled: () => useWorkspaceUIStore.getState().setFlushPaused(userId, false),
  });
}

function invalidateWorkspaceAnalytics(queryClient: ReturnType<typeof useQueryClient>, userId: string) {
  void queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
  void queryClient.invalidateQueries({ queryKey: workspaceKeys.analytics(userId, 12) });
}

export function useCreateScheduleVersion(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateScheduleVersionInput & { habitId: string }) => {
      const { habitId, ...schedule } = input;
      return apiFetch<{ schedule: unknown }>("/api/workspace/schedules", {
        method: "POST",
        body: JSON.stringify({ habitId, schedule }),
      });
    },
    onSuccess: () => {
      invalidateWorkspaceAnalytics(queryClient, userId);
      toast.success("Schedule updated");
    },
    onError: (error) => toast.error("Could not update schedule", { description: errorMessage(error) }),
  });
}

export function useCreateException(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ScheduleExceptionInput & { habitId: string; clearBareMisses?: boolean }) => {
      const { habitId, clearBareMisses, ...exception } = input;
      if (clearBareMisses) assertCheckInsSynced(userId, habitId, exception.startDate);
      return apiFetch<{ exception: ScheduleException }>("/api/workspace/exceptions", {
        ...scopedRequest(userId),
        method: "POST",
        body: JSON.stringify({ habitId, exception, clearBareMisses }),
      });
    },
    onSuccess: async ({ exception }, { startDate, clearBareMisses }) => {
      const key = workspaceKeys.bootstrap(userId);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<BootstrapData>(key, (data) => data && {
        ...data, exceptions: [...data.exceptions.filter(({ id }) => id !== exception.id), exception],
      });
      invalidateWorkspaceAnalytics(queryClient, userId);
      toast.success(clearBareMisses ? "Day excused" : "Break saved");
      if (clearBareMisses) {
        const month = startDate.slice(0, 7);
        void queryClient.invalidateQueries({ queryKey: workspaceKeys.snapshot(userId, month) });
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.logs(userId, month) });
      }
    },
    onError: (error) => toast.error("Could not save break", { description: errorMessage(error) }),
  });
}

export function useDeleteException(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; date: string }) =>
      apiFetch<{ deleted: boolean }>(`/api/workspace/exceptions?id=${encodeURIComponent(id)}`, {
        ...scopedRequest(userId),
        method: "DELETE",
      }),
    onSuccess: async (_result, { id, date }) => {
      const key = workspaceKeys.bootstrap(userId);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<BootstrapData>(key, (data) => data && {
        ...data, exceptions: data.exceptions.filter((exception) => exception.id !== id),
      });
      invalidateWorkspaceAnalytics(queryClient, userId);
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.snapshot(userId, date.slice(0, 7)) });
      toast.success("Break removed");
    },
    onError: (error) => toast.error("Could not remove break", { description: errorMessage(error) }),
  });
}

export function useOnboarding(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { mode: "defaults" | "scratch"; weekStartsOn?: WeekStart }) =>
      apiFetch<{ habits: Habit[] }>("/api/workspace/onboarding", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.bootstrap(userId) });
      toast.success("You're all set");
    },
    onError: (error) => toast.error("Could not finish setup", { description: errorMessage(error) }),
  });
}

export function useUpdateProfile(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatchInput) =>
      apiFetch<{ user: UserProfile }>("/api/workspace/profile", {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: ({ user }) => {
      queryClient.setQueryData<BootstrapData>(workspaceKeys.bootstrap(userId), (current) =>
        current ? { ...current, user } : current
      );
      toast.success("Profile saved");
    },
    onError: (error) => toast.error("Could not save profile", { description: errorMessage(error) }),
  });
}

export function useUpdatePreferences(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: PreferencesPatchSchemaType) =>
      apiFetch<{ user: UserProfile }>("/api/workspace/preferences", {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: ({ user }) => {
      queryClient.setQueryData<BootstrapData>(workspaceKeys.bootstrap(userId), (current) =>
        current ? { ...current, user } : current
      );
      toast.success("Preferences saved");
    },
    onError: (error) => toast.error("Could not save preferences", { description: errorMessage(error) }),
  });
}
