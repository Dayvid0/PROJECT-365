// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceQueryProvider } from "@/components/providers/query-provider";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { Habit, HabitLog, HabitLogEdit, HabitSchedule, ScheduleException } from "@/domain/types";
import { getBrowserQueryClient } from "@/lib/query/query-client";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import TodayPage from "./page";

const userId = "today-test";
const date = "2026-12-07";
const updatedAt = `${date}T12:00:00.000Z`;
const fixedNow = Date.parse(updatedAt);
const habit: Habit = {
  id: "walk", name: "Walk", description: null, category: "health", order: 0, isActive: true,
  createdAt: updatedAt, color: "#237140", kind: "check_in", targetValue: null, unit: null, targetDurationSeconds: null,
};
const schedule: HabitSchedule = {
  id: "walk-schedule", habitId: habit.id, version: 1, effectiveFrom: `${date.slice(0, 7)}-01`, effectiveTo: null,
  cadence: "daily", weekdays: [], timesPerWeek: null, intervalDays: null, monthDay: null, timesPerDay: 1,
  targetValue: null, unit: null, targetDurationSeconds: null, dayStartMinute: 0, timezone: "UTC", anchorDate: date, createdAt: updatedAt,
};
const user = {
  id: userId, name: "Today test", email: "today@example.test", timezone: "UTC", theme: "dark",
  notificationTime: "09:00", onboardingCompleted: true, streakPolicy: "strict", remindersEnabled: false,
  quietHoursStart: "22:00", quietHoursEnd: "07:00", dailyReflectionEnabled: false, weekStartsOn: 1,
  journalHabitId: null, createdAt: updatedAt,
};
const overview = {
  date, timezone: "UTC", generatedAt: updatedAt,
  tasks: { today: [], overdue: [], completedToday: 0 },
  habits: { scheduled: 1, completed: 0, partial: 0, today: [] },
  planner: { today: [], next7Days: [] },
  finance: { unavailable: true },
  focus: { active: null, last7Days: [] },
  goals: { active: [] },
  reading: { current: null },
  pulse: {
    today: { habitsScheduled: 1, habitsCompleted: 0, habitsPartial: 0, tasksCompleted: 0, tasksDueOpen: 0, focusSeconds: 0 },
    last7Days: {
      from: "2026-12-01", habitsScheduled: 0, habitsCompleted: 0, habitsPartial: 0,
      habitRatePercent: null, previousHabitRatePercent: null, tasksCompleted: 0,
      focusSeconds: 0, readingPages: 0, readingMinutes: 0,
    },
    missedYesterday: [], streaks: [], overdueTaskCount: 0,
  },
};
const quote = {
  id: 1, text: "Test quote", author: "Tester", tags: [], date, surface: "today",
  attribution: "QuoteSlate", attributionUrl: "https://example.test", license: "CC0", source: "test",
};

function openToday(options: { waitForSave?: Promise<void> } = {}) {
  let logs: HabitLog[] = [];
  const exceptions: ScheduleException[] = [];
  const writes: HabitLogEdit[] = [];
  const putRequests: HabitLogEdit[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/workspace/bootstrap") return Response.json({
      user, habits: [habit], schedules: [schedule], exceptions, reminders: [], pendingLogCount: 0,
    });
    if (path === `/api/workspace/logs?month=${date.slice(0, 7)}`) {
      return Response.json({ logs });
    }
    if (path === `/api/workspace/overview?date=${date}`) {
      return Response.json(overview);
    }
    if (path.startsWith("/api/quotes/today?")) {
      return Response.json({ quote });
    }
    if (path === "/api/quotes/favorites") {
      return Response.json({ quotes: [] });
    }
    if (path === "/api/workspace/logs" && init?.method === "PUT") {
      const edits = JSON.parse(String(init.body)) as HabitLogEdit[];
      putRequests.push(edits);
      if (options.waitForSave) await options.waitForSave;
      for (const edit of edits) {
        writes.push(edit);
        const index = logs.findIndex((log) => log.habitId === edit.habitId && log.date === edit.date &&
          (log.occurrence ?? 1) === (edit.occurrence ?? 1));
        const next = { status: 0 as const, ...logs[index], ...edit };
        if (index < 0) logs = [...logs, next];
        else logs = logs.map((log, i) => i === index ? next : log);
      }
      return Response.json({ saved: 1 });
    }
    throw new Error(`Unexpected test request: ${path}`);
  }));

  render(
    <WorkspaceProvider userId={userId}>
      <WorkspaceQueryProvider><TodayPage /></WorkspaceQueryProvider>
    </WorkspaceProvider>
  );
  return { writes, putRequests };
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockImplementation(() => fixedNow);
});

afterEach(() => {
  cleanup();
  getBrowserQueryClient().clear();
  useWorkspaceUIStore.getState().clearPending(userId, true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("blocks a same-tick double save while the first PUT is in flight", async () => {
  let finishSave!: () => void;
  const { writes, putRequests } = openToday({
    waitForSave: new Promise<void>((resolve) => { finishSave = resolve; }),
  });
  // Today renders both desktop and mobile habit rows; either opens the same dialog.
  const habitButtons = await screen.findAllByRole("button", { name: /^Walk: Check in/i }, { timeout: 15000 });
  const habitButton = habitButtons[0];
  expect(habitButton).toBeDefined();
  fireEvent.click(habitButton!);
  const dialog = within(await screen.findByRole("dialog", { name: "Walk" }));
  fireEvent.click(dialog.getByRole("button", { name: "Done" }));
  const form = dialog.getByRole("button", { name: "Save check-in" }).closest("form");
  expect(form).not.toBeNull();
  act(() => {
    form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await waitFor(() => expect(putRequests).toHaveLength(1));
  // Let any queued microtasks run so an unguarded second save would surface.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(putRequests).toHaveLength(1);
  // PR #6 closes the dialog immediately on the first save while the PUT is in flight.
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Walk" })).toBeNull());
  finishSave();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(putRequests).toHaveLength(1);
});

describe("Today date navigation", () => {
  it("stops Next day at today in the account timezone", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      if (path === "/api/workspace/bootstrap") {
        return Response.json({
          user: { timezone: "UTC", weekStartsOn: 1 },
          habits: [],
          schedules: [],
          exceptions: [],
        });
      }
      if (path.startsWith("/api/workspace/logs?")) return Response.json({ logs: [] });
      if (path.startsWith("/api/workspace/overview?")) return Response.json({});
      if (path.startsWith("/api/quotes/today?")) {
        return Response.json({
          quote: {
            id: 1,
            text: "Test quote",
            author: "Author",
            tags: [],
            date: "2026-12-30",
            surface: "today",
            attribution: "Attribution",
            attributionUrl: "https://example.test",
            license: "Test",
            source: "Test",
          },
        });
      }
      if (path === "/api/quotes/favorites") return Response.json({ quotes: [] });
      return Response.json({});
    }));

    render(
      <WorkspaceProvider userId={userId}>
        <WorkspaceQueryProvider><TodayPage /></WorkspaceQueryProvider>
      </WorkspaceProvider>
    );

    const nextButtons = await screen.findAllByRole("button", { name: "Next day" });
    expect(nextButtons.length).toBeGreaterThan(0);
    for (const button of nextButtons) expect(button).toBeDisabled();

    fireEvent.click(screen.getAllByRole("button", { name: "Previous day" })[0]!);
    await waitFor(() => {
      for (const button of screen.getAllByRole("button", { name: "Next day" })) {
        expect(button).toBeEnabled();
      }
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Next day" })[0]!);
    await waitFor(() => {
      for (const button of screen.getAllByRole("button", { name: "Next day" })) {
        expect(button).toBeDisabled();
      }
    });
  });
});
