// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { DueNudgeToaster } from "@/components/today/due-nudge-toaster";
import type { BootstrapData } from "@/domain/types";
import { workspaceKeys } from "@/lib/query/query-keys";
import NotificationsPage from "../page";

vi.mock("next/navigation", () => {
  const router = { push: vi.fn() };
  return { useRouter: () => router };
});

const date = "2026-03-02";
const habitId = "morning-walk";
const toastText = "In-app nudge: Morning walk is due now";

function openNotifications(userId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData<BootstrapData>(workspaceKeys.bootstrap(userId), {
    user: {
      id: userId, name: "Test account", email: "reminders@example.test", timezone: "Africa/Kampala",
      theme: "light", notificationTime: "08:00", onboardingCompleted: true, streakPolicy: "strict",
      remindersEnabled: true, quietHoursStart: "22:00", quietHoursEnd: "07:00", dailyReflectionEnabled: true, weekStartsOn: 1,
    journalHabitId: null, createdAt: `${date}T00:00:00Z`,
    },
    habits: [{
      id: habitId, name: "Morning walk", description: null, category: "health", order: 0,
      isActive: true, createdAt: `${date}T00:00:00Z`, color: "#123456", kind: "check_in",
      targetValue: null, unit: null, targetDurationSeconds: null,
    }],
    schedules: [{
      id: "daily-walk", habitId, version: 1, effectiveFrom: date, effectiveTo: null, cadence: "daily",
      weekdays: [], timesPerWeek: null, intervalDays: null, monthDay: null, timesPerDay: 1,
      targetValue: null, unit: null, targetDurationSeconds: null, dayStartMinute: 0,
      timezone: "Africa/Kampala", anchorDate: date, createdAt: `${date}T00:00:00Z`,
    }],
    exceptions: [],
    reminders: [{
      id: "walk-reminder", habitId, enabled: true, time: "09:00", weekdays: [],
      snoozeMinutes: 10, stopAfterCompletion: true, createdAt: `${date}T00:00:00Z`,
    }],
    pendingLogCount: 0,
  });
  client.setQueryData(workspaceKeys.logs(userId, date.slice(0, 7)), { logs: [] });
  render(
    <QueryClientProvider client={client}>
      <WorkspaceProvider userId={userId}>
        <NotificationsPage />
        <DueNudgeToaster />
        <Toaster />
      </WorkspaceProvider>
    </QueryClientProvider>
  );
  return client;
}

function advanceMinutes(minutes: number) {
  act(() => { vi.advanceTimersByTime(minutes * 60_000); });
  // Sonner renders and removes toasts on timers after the reminder update.
  act(() => { vi.advanceTimersByTime(500); });
}

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.useRealTimers();
});

it("shows another in-app pop-up when a snoozed reminder is due again", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${date}T08:59:00+03:00`));
  openNotifications("snooze-workspace");

  advanceMinutes(1);
  expect(screen.getByText("Scheduled for 09:00 · Due now")).toBeInTheDocument();
  expect(screen.queryByText(toastText)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Snooze 10m" }));
  expect(screen.getByText("Scheduled for 09:00 · Snoozed")).toBeInTheDocument();
  advanceMinutes(9);
  expect(screen.queryByText(toastText)).not.toBeInTheDocument();

  advanceMinutes(2);
  expect(screen.getByText("Scheduled for 09:00 · Due now")).toBeInTheDocument();
  expect(screen.queryByText(toastText)).toBeInTheDocument();
});
