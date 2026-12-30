// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Habit, HabitLog, HabitSchedule } from "@/domain/types";
import { HabitGridTable } from "./habit-grid-table";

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

afterEach(cleanup);

describe("HabitGridTable future dates", () => {
  it("disables future cells, keeps saved future logs visible, and still opens today and past cells", () => {
    const onOpenCell = vi.fn();
    const futureLog: HabitLog = {
      habitId: habit.id,
      date: "2026-12-11",
      status: 1,
      updatedAt: "2026-12-11T12:00:00.000Z",
    };

    render(
      <HabitGridTable
        month="2026-12"
        weekStartsOn={1}
        today="2026-12-10"
        habits={[habit]}
        logs={[futureLog]}
        schedules={[schedule]}
        exceptions={[]}
        onOpenCell={onOpenCell}
      />
    );

    const future = screen.getByRole("button", { name: /Walk on Dec 11: Future date/i });
    expect(future).toBeDisabled();
    expect(future).toHaveTextContent("✔");
    expect(future).toHaveAttribute("title", "Walk on Dec 11: Future date — check-ins open on this day");
    fireEvent.click(future);
    expect(onOpenCell).not.toHaveBeenCalled();

    const today = screen.getByRole("button", { name: /^Walk on Dec 10:/i });
    fireEvent.click(today);
    expect(onOpenCell).toHaveBeenLastCalledWith(habit.id, "2026-12-10", expect.any(HTMLButtonElement));

    const past = screen.getByRole("button", { name: /^Walk on Dec 9:/i });
    fireEvent.click(past);
    expect(onOpenCell).toHaveBeenLastCalledWith(habit.id, "2026-12-09", expect.any(HTMLButtonElement));
  });
});
