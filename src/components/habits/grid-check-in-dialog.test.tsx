// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { WorkspaceQueryProvider } from "@/components/providers/query-provider";
import type { Habit, HabitSchedule } from "@/domain/types";
import { getBrowserQueryClient } from "@/lib/query/query-client";
import { GridCheckInDialog } from "./grid-check-in-dialog";

const habit: Habit = {
  id: "walk",
  name: "Walk",
  description: null,
  category: "health",
  order: 0,
  isActive: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  color: "#237140",
  kind: "check_in",
  targetValue: null,
  unit: null,
  targetDurationSeconds: null,
};

const schedule: HabitSchedule = {
  id: "walk-schedule",
  habitId: habit.id,
  version: 1,
  effectiveFrom: "2026-12-01",
  effectiveTo: null,
  cadence: "daily",
  weekdays: [],
  timesPerWeek: null,
  intervalDays: null,
  monthDay: null,
  timesPerDay: 1,
  targetValue: null,
  unit: null,
  targetDurationSeconds: null,
  dayStartMinute: 0,
  timezone: "UTC",
  anchorDate: "2026-12-01",
  createdAt: "2026-12-01T00:00:00.000Z",
};

afterEach(() => {
  cleanup();
  getBrowserQueryClient().clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("GridCheckInDialog future guard", () => {
  it("does not save a check-in when the selected date is after the account's today", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <WorkspaceProvider userId="dialog-test">
        <WorkspaceQueryProvider>
          <GridCheckInDialog
            userId="dialog-test"
            today="2026-12-10"
            selection={{ habit, date: "2026-12-11" }}
            logs={[]}
            schedules={[schedule]}
            exceptions={[]}
            opener={createRef<HTMLButtonElement>()}
            fallbackFocus={createRef<HTMLHeadingElement>()}
            onClose={() => undefined}
          />
        </WorkspaceQueryProvider>
      </WorkspaceProvider>
    );

    const dialog = within(screen.getByRole("dialog", { name: "Walk" }));
    fireEvent.click(dialog.getByRole("button", { name: "Done" }));
    fireEvent.click(dialog.getByRole("button", { name: "Save check-in" }));

    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
    expect(dialog.getByRole("button", { name: "Save check-in" })).toBeInTheDocument();
  });
});
