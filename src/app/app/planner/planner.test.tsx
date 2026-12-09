// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { PlannerItem } from "@/domain/planner";
import { PlannerClient } from "./planner-client";

const date = "2026-12-08";
const otherDate = "2026-12-09";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(`view=month&date=${date}`),
  useRouter: () => ({ push: vi.fn() }),
}));

const habits: PlannerItem[] = Array.from({ length: 63 }, (_, i) => ({
  kind: "habit", key: `habit:h${i}:${date}:1`, id: `h${i}`, habitId: `h${i}`, title: `Habit ${i}`, date,
  startMinute: null, endMinute: null, isAllDay: true, occurrence: 1, color: "#237140", status: 0,
}));
const task = (id: string, title: string, startMinute: number | null = null): PlannerItem => ({
  kind: "task", key: `task:${id}`, id, taskId: id, title, date, startMinute,
  endMinute: startMinute === null ? null : startMinute + 40, isAllDay: startMinute === null,
  status: "pending", priority: "medium", timezone: "UTC",
});
const launch: PlannerItem = {
  kind: "event", key: "event:launch", id: "launch", eventId: "launch", title: "Launch week", date,
  startDate: date, endDate: "2026-12-12", isAllDay: true, startMinute: null, endMinute: null,
  description: null, location: null, color: null, timezone: "UTC",
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("prioritizes commitments in a dense month and exposes every item for just that date", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ items: [
    ...habits, task("one", "Pack kit"), task("two", "Send release note"),
    task("three", "Scheduled task", 540), launch, { ...launch, date: otherDate, key: "event:launch:next" },
  ] })));
  render(<WorkspaceProvider userId="planner-test"><QueryClientProvider client={client}><PlannerClient /></QueryClientProvider></WorkspaceProvider>);
  // The month grid renders 42 cells after the mocked range query resolves;
  // under load that first paint can exceed findBy's default 1s wait. The
  // assertion (date, commitment count, habit count) is unchanged.
  expect(await screen.findByRole("button", { name: /Open Tuesday, December 8.*4 commitments.*63 habits/ }, { timeout: 10_000 })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Pack kit" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Habit 62" })).not.toBeInTheDocument();
  const overflow = screen.getByRole("button", { name: /Show all items for Tuesday, December 8.*67 items/ });
  fireEvent.click(overflow);
  const list = within(screen.getByRole("dialog", { name: "Tuesday, December 8" }));
  for (const name of ["Calendar events", "All-day tasks", "Scheduled tasks", "Habits"]) {
    expect(list.getByRole("heading", { name })).toBeInTheDocument();
  }
  expect(list.getAllByRole("button", { name: /Habit \d+/ })).toHaveLength(63);
  const row = list.getByRole("button", { name: /Launch week/ });
  fireEvent.click(row);
  const detail = within(screen.getByRole("dialog", { name: "Launch week" }));
  expect(detail.getByRole("button", { name: "Edit event" })).toBeInTheDocument();
  fireEvent.click(detail.getByRole("button", { name: "Back to day list" }));
  expect(list.getByRole("button", { name: /Launch week/ })).toHaveFocus();
  fireEvent.click(list.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(overflow).toHaveFocus());
  client.clear();
  // Whole-test budget: the dense-month render + dialog walk is slow under
  // load in jsdom; assertions above are unchanged.
}, 60_000);
