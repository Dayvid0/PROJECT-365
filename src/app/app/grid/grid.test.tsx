// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceQueryProvider } from "@/components/providers/query-provider";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { Habit, HabitLog, HabitLogEdit, HabitSchedule, ScheduleException } from "@/domain/types";
import { getBrowserQueryClient } from "@/lib/query/query-client";
import { CELEBRATION_EVENT, type CelebrationDetail } from "@/lib/rewards/celebrate";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import GridPage from "./page";

const userId = "grid-test";
const date = "2026-12-07";
const updatedAt = `${date}T12:00:00.000Z`;
const habit: Habit = {
  id: "walk", name: "Walk", description: null, category: "health", order: 0, isActive: true,
  createdAt: updatedAt, color: "#237140", kind: "check_in", targetValue: null, unit: null, targetDurationSeconds: null,
};
const schedule: HabitSchedule = {
  id: "walk-schedule", habitId: habit.id, version: 1, effectiveFrom: `${date.slice(0, 7)}-01`, effectiveTo: null,
  cadence: "daily", weekdays: [], timesPerWeek: null, intervalDays: null, monthDay: null, timesPerDay: 2,
  targetValue: null, unit: null, targetDurationSeconds: null, dayStartMinute: 0, timezone: "UTC", anchorDate: date, createdAt: updatedAt,
};

function openGrid(options: {
  habit?: Partial<Habit>;
  schedule?: Partial<HabitSchedule>;
  logs?: HabitLog[];
  prevLogs?: HabitLog[];
  readWhileOffline?: () => HabitLog[];
  waitForSave?: Promise<void>;
  failSave?: boolean;
} = {}) {
  let logs = options.logs ?? [];
  let exceptions: ScheduleException[] = [];
  const writes: HabitLogEdit[] = [];
  const putRequests: HabitLogEdit[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/workspace/bootstrap") return Response.json({
      user: { timezone: "UTC", weekStartsOn: 1 }, habits: [{ ...habit, ...options.habit }], schedules: [{ ...schedule, ...options.schedule }], exceptions,
    });
    if (path === `/api/workspace/logs?month=${date.slice(0, 7)}`) {
      return Response.json({ logs: navigator.onLine ? logs : options.readWhileOffline?.() ?? logs });
    }
    if (/^\/api\/workspace\/logs\?month=\d{4}-\d{2}$/.test(path)) {
      // Previous-month read used only to tell in-use habits from abandoned ones.
      return Response.json({ logs: options.prevLogs ?? [] });
    }
    if (path === "/api/workspace/logs" && init?.method === "PUT") {
      const edits = JSON.parse(String(init.body)) as HabitLogEdit[];
      putRequests.push(edits);
      if (options.waitForSave) await options.waitForSave;
      if (options.failSave) {
        return Response.json({ error: { code: "REQUEST_FAILED", message: "Could not save." } }, { status: 400 });
      }
      const results: Array<{
        key: string; habitId: string; date: string; occurrence: number;
        outcome: "applied"; log: HabitLog;
      }> = [];
      for (const edit of edits) {
        writes.push(edit);
        const index = logs.findIndex((log) => log.habitId === edit.habitId && log.date === edit.date &&
          (log.occurrence ?? 1) === (edit.occurrence ?? 1));
        const next = { status: 0 as const, ...logs[index], ...edit, version: (logs[index]?.version ?? 0) + 1 };
        if (index < 0) logs = [...logs, next];
        else logs = logs.map((log, i) => i === index ? next : log);
        results.push({
          key: `${next.date}_${next.habitId}_${next.occurrence ?? 1}`,
          habitId: next.habitId, date: next.date, occurrence: next.occurrence ?? 1,
          outcome: "applied", log: next,
        });
      }
      return Response.json({ saved: results.length, results });
    }
    if (path === "/api/workspace/exceptions" && init?.method === "POST") {
      const { exception, clearBareMisses } = JSON.parse(String(init.body));
      expect(clearBareMisses).toBe(true);
      expect(exception).toMatchObject({ startDate: date, endDate: date, kind: "skip" });
      const created = { ...exception, id: "skip", habitId: habit.id, createdAt: updatedAt };
      exceptions = [...exceptions, created];
      logs = logs.filter((log) => log.status > 0 || log.value != null || log.note);
      return Response.json({ exception: created }, { status: 201 });
    }
    if (path === "/api/workspace/exceptions?id=skip" && init?.method === "DELETE") {
      exceptions = [];
      return Response.json({ deleted: true });
    }
    throw new Error(`Unexpected test request: ${path}`);
  }));

  const mount = () => render(
    <WorkspaceProvider userId={userId}>
      <WorkspaceQueryProvider><GridPage /></WorkspaceQueryProvider>
    </WorkspaceProvider>
  );
  mount();
  return { writes, putRequests, mount };
}

function cellName(status: string) {
  return new RegExp(`^Walk on Dec 7: ${status}(?:$| ·)`, "i");
}

async function openCell(status: string) {
  const cell = await screen.findByRole("button", { name: cellName(status) }, { timeout: 15000 });
  cell.focus();
  fireEvent.click(cell);
  return { cell, dialog: within(screen.getByRole("dialog", { name: "Walk" })) };
}

async function save(dialog: ReturnType<typeof within>) {
  const button = dialog.getByRole("button", { name: "Save check-in" });
  fireEvent.click(button);
  // QA D10: a successful save closes the dialog.
  await waitFor(() => expect(button).not.toBeInTheDocument());
}

/** Reopen the Walk cell after an auto-close, whatever its aggregate status. */
async function reopenCell() {
  const cell = await screen.findByRole("button", { name: /^Walk on Dec 7:/i }, { timeout: 15000 });
  fireEvent.click(cell);
  const dialog = within(await screen.findByRole("dialog", { name: "Walk" }));
  return { cell, dialog };
}

beforeEach(() => {
  window.history.replaceState(null, "", `/app/grid#grid-day-${date}`);
});

afterEach(() => {
  cleanup();
  getBrowserQueryClient().clear();
  useWorkspaceUIStore.getState().clearPending(userId, true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("edits only the selected occurrence and aggregates both occurrences in the cell", async () => {
  const { writes } = openGrid();
  const { dialog } = await openCell("No log");
  fireEvent.click(dialog.getByRole("button", { name: "Done" }));
  fireEvent.change(dialog.getByRole("textbox", { name: "Note" }), { target: { value: "First check-in only" } });
  await save(dialog);
  expect(writes[0]).toMatchObject({ occurrence: 1, status: 1, note: "First check-in only" });

  const second = (await reopenCell()).dialog;
  fireEvent.change(second.getByRole("combobox", { name: "Check-in" }), { target: { value: "2" } });
  expect(second.getByRole("textbox", { name: "Note" })).toHaveValue("");
  fireEvent.click(second.getByRole("button", { name: "Partial" }));
  await save(second);
  expect(writes[1]).toMatchObject({ occurrence: 2, status: 0.5 });
  expect(writes[1]).not.toHaveProperty("note");

  const third = await reopenCell();
  fireEvent.change(third.dialog.getByRole("combobox", { name: "Check-in" }), { target: { value: "2" } });
  fireEvent.click(third.dialog.getByRole("button", { name: "Done" }));
  await save(third.dialog);

  await waitFor(() => expect(third.cell).toHaveFocus());
  expect(third.cell).toHaveAccessibleName(cellName("Done"));
});

function listenForCelebrations() {
  const celebrations: CelebrationDetail[] = [];
  const listener = (event: Event) => {
    celebrations.push((event as CustomEvent<CelebrationDetail>).detail);
  };
  window.addEventListener(CELEBRATION_EVENT, listener);
  return {
    celebrations,
    stop: () => window.removeEventListener(CELEBRATION_EVENT, listener),
  };
}

it("closes immediately while the check-in save is still in flight and restores focus", async () => {
  let finishSave!: () => void;
  const celebrations = listenForCelebrations();
  try {
    const { writes } = openGrid({ waitForSave: new Promise<void>((resolve) => { finishSave = resolve; }) });
    const { cell, dialog } = await openCell("No log");
    fireEvent.click(dialog.getByRole("button", { name: "Done" }));
    fireEvent.click(dialog.getByRole("button", { name: "Save check-in" }));

    // The dialog closes, the celebration plays, and the grid updates optimistically
    // before the delayed PUT resolves.
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Walk" })).toBeNull());
    await waitFor(() => expect(cell).toHaveFocus());
    await waitFor(() => expect(cell).toHaveAccessibleName(cellName("Partial")));
    expect(celebrations.celebrations).toEqual([{ emoji: "🔥", label: "Walk complete" }]);
    expect(writes).toHaveLength(0);

    finishSave();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ occurrence: 1, status: 1 });
    expect(celebrations.celebrations).toEqual([{ emoji: "🔥", label: "Walk complete" }]);
  } finally {
    celebrations.stop();
  }
});

it("does not celebrate partial saves or note-only edits", async () => {
  const celebrations = listenForCelebrations();
  try {
    openGrid();
    const { dialog } = await openCell("No log");
    fireEvent.click(dialog.getByRole("button", { name: "Partial" }));
    await save(dialog);
    expect(celebrations.celebrations).toEqual([]);

    const noteOnly = await reopenCell();
    fireEvent.change(noteOnly.dialog.getByRole("textbox", { name: "Note" }), { target: { value: "Progress note" } });
    await save(noteOnly.dialog);
    expect(celebrations.celebrations).toEqual([]);
  } finally {
    celebrations.stop();
  }
});

it("rolls back the optimistic check-in if a background save fails", async () => {
  openGrid({ failSave: true });
  const { cell, dialog } = await openCell("No log");
  fireEvent.click(dialog.getByRole("button", { name: "Done" }));
  fireEvent.click(dialog.getByRole("button", { name: "Save check-in" }));

  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Walk" })).toBeNull());
  await waitFor(() => expect(cell).toHaveAccessibleName(cellName("No log")));
});

it("blocks a same-tick double save while the first PUT is in flight", async () => {
  let finishSave!: () => void;
  const { writes, putRequests } = openGrid({
    waitForSave: new Promise<void>((resolve) => { finishSave = resolve; }),
  });
  const { dialog } = await openCell("No log");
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

it("uses the scheduled target, and changing a note does not rewrite the count", async () => {
  const { writes } = openGrid({
    habit: { kind: "count", targetValue: 2, unit: "glasses" }, schedule: { targetValue: 5, unit: "glasses", timesPerDay: 1 },
  });
  const { dialog } = await openCell("No log");
  fireEvent.change(dialog.getByRole("spinbutton", { name: "Amount" }), { target: { value: "3.5" } });
  await save(dialog);
  expect(writes[0]).toMatchObject({ status: 0.5, value: 3.5, unit: "glasses" });
  const again = await reopenCell();
  fireEvent.change(again.dialog.getByRole("textbox", { name: "Note" }), { target: { value: "Still going" } });
  await save(again.dialog);
  expect(writes[1]).toMatchObject({ note: "Still going" });
  expect(writes[1]).not.toHaveProperty("value");
  expect(writes[1]).not.toHaveProperty("status");
  await waitFor(() => expect(again.cell).toHaveAccessibleName(cellName("Partial")));
});

it("clears a plain miss through the excuse flow and returns to no log on undo", async () => {
  openGrid({ schedule: { timesPerDay: 1 }, logs: [{ habitId: habit.id, date, status: 0, updatedAt }] });
  const { cell, dialog } = await openCell("Missed");
  fireEvent.click(dialog.getByRole("button", { name: "Excuse day" }));
  await waitFor(() => expect(dialog.getByText("Excused — not counted")).toBeInTheDocument());
  fireEvent.click(dialog.getByRole("button", { name: "Remove excuse" }));
  await waitFor(() => expect(dialog.getByText("No log")).toBeInTheDocument());
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(cell).toHaveAccessibleName(cellName("No log")));
});

it("reopens a paused timer for the same occurrence without sharing it with other occurrences", async () => {
  const start = Date.parse(updatedAt);
  let clock = start;
  vi.spyOn(Date, "now").mockImplementation(() => clock);
  const { writes } = openGrid({
    habit: { kind: "timer", targetDurationSeconds: 10 }, schedule: { targetDurationSeconds: 30 },
  });
  const { dialog } = await openCell("No log");
  fireEvent.change(dialog.getByRole("combobox", { name: "Check-in" }), { target: { value: "2" } });
  fireEvent.click(dialog.getByRole("button", { name: "Start timer" }));
  clock += 17_000;
  fireEvent.click(dialog.getByRole("button", { name: "Pause timer" }));
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  const reopened = (await openCell("No log")).dialog;
  expect(reopened.getByLabelText("Timer elapsed")).toHaveTextContent("0m 00s");
  fireEvent.change(reopened.getByRole("combobox", { name: "Check-in" }), { target: { value: "2" } });
  expect(reopened.getByLabelText("Timer elapsed")).toHaveTextContent("0m 17s");
  fireEvent.click(reopened.getByRole("button", { name: "Finish timer" }));
  // QA D10: finishing (saving) the timer auto-closes the dialog.
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Walk" })).toBeNull());
  expect(writes).toEqual([expect.objectContaining({
    occurrence: 2, value: 17, status: 0.5, unit: "seconds", source: "timer",
    startedAt: updatedAt, endedAt: `${date}T12:00:17.000Z`,
  })]);
});

it("replays an offline note after remount without overwriting a newer count", async () => {
  let online = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const original = { habitId: habit.id, date, updatedAt, occurrence: 1, status: 0.5 as const, value: 2, unit: "glasses", note: "Original" };
  const { writes, mount } = openGrid({
    habit: { kind: "count", targetValue: 5, unit: "glasses" }, schedule: { targetValue: 5, timesPerDay: 1 },
    readWhileOffline: () => [original],
    logs: [{ ...original, status: 1, value: 5 }],
  });
  const { dialog } = await openCell("Partial");
  expect(dialog.getByRole("button", { name: "Excuse day" })).toBeDisabled();
  fireEvent.change(dialog.getByRole("textbox", { name: "Note" }), { target: { value: "Saved offline" } });
  await save(dialog);
  expect(writes).toEqual([]);

  cleanup();
  getBrowserQueryClient().clear();
  mount();
  const reopened = (await openCell("Partial")).dialog;
  expect(reopened.getByRole("textbox", { name: "Note" })).toHaveValue("Saved offline");
  online = true;
  fireEvent(window, new Event("online"));
  await waitFor(() => expect(reopened.getByRole("spinbutton", { name: "Amount" })).toHaveValue(5), { timeout: 6000 });
  expect(reopened.getByRole("textbox", { name: "Note" })).toHaveValue("Saved offline");
  expect(writes).toEqual([{ habitId: habit.id, date, updatedAt: expect.any(String), occurrence: 1, note: "Saved offline" }]);
});

it("hides a long-abandoned scheduled habit with no logs this or last month", async () => {
  openGrid({
    habit: { createdAt: "2026-01-01T00:00:00.000Z" },
    schedule: { effectiveFrom: "2026-01-01", anchorDate: "2026-01-01" },
  });

  expect(await screen.findByText("No habits tracked in this month", undefined, { timeout: 15000 })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Walk" })).toBeNull();
});

it("shows a scheduled habit whose last log was last month", async () => {
  openGrid({
    habit: { createdAt: "2026-01-01T00:00:00.000Z" },
    schedule: { effectiveFrom: "2026-01-01", anchorDate: "2026-01-01" },
    prevLogs: [{ habitId: habit.id, date: "2026-11-20", status: 1, updatedAt: "2026-11-20T12:00:00.000Z" }],
  });

  await screen.findByRole("button", { name: cellName("No log") }, { timeout: 15000 });
});
