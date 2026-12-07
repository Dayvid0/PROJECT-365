// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { Area } from "@/domain/conquest";
import styles from "./daily-conquest.module.css";
import { DailyConquestPanel } from "./daily-conquest";

const areas = [
  { id: "physical", name: "Physical", description: "Move, train, and care for your body.", habitsDone: 1, habitsTotal: 6 },
  { id: "mental", name: "Mental", description: "Learn, build, and sharpen your mind.", habitsDone: 1, habitsTotal: 3 },
  { id: "financial", name: "Financial", description: "Do the work that builds stability and opportunity.", habitsDone: 0, habitsTotal: 0 },
  { id: "spiritual", name: "Spiritual", description: "Reflect, reset, and stay grounded.", habitsDone: 1, habitsTotal: 1 },
] satisfies [Area, ...Area[]];

function openPanel(sample: Area[] = areas) {
  const client = new QueryClient();
  const view = (data: Area[]) => (
    <QueryClientProvider client={client}>
      <WorkspaceProvider userId="conquest-test">
        <DailyConquestPanel areas={data} nextHabitOrder={10} />
      </WorkspaceProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(view(sample));
  return (data: Area[]) => rerender(view(data));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("renders the sample with four area headings, 3 of 4 wins, and rounded percentages", () => {
  openPanel();
  const panel = within(screen.getByRole("region", { name: "Four areas, one day." }));
  expect(panel.getByText("3 of 4 wins today")).toBeInTheDocument();
  expect(panel.getByText("3 of 4 areas have progress. The rest are still available.")).toBeInTheDocument();
  const columns = within(panel.getByRole("list")).getAllByRole("listitem");

  expect(columns.map((column) => within(column).getByRole("heading", { level: 3 }).textContent)).toEqual([
    "Physical", "Mental", "Financial", "Spiritual",
  ]);
  expect(columns.map((column) => column.querySelector(`.${styles.percent}`)?.textContent)).toEqual([
    "17%", "33%", "—", "100%",
  ]);
  const physical = within(columns[0]!);
  expect(physical.getByText("Progress recorded")).toBeInTheDocument();
  expect(physical.getByText("1 of 6 done")).toBeInTheDocument();
  const financial = within(columns[2]!);
  expect(financial.getByText("No habits scheduled")).toBeInTheDocument();
  expect(financial.getByText("Nothing yet")).toBeInTheDocument();
  expect(financial.getByRole("button", { name: "+ Add a habit in Financial" })).toBeInTheDocument();
  expect(within(columns[3]!).getByText("Complete")).toBeInTheDocument();
  expect(panel.getAllByText("WIN")).toHaveLength(3);
});

it("shows a scheduled area with nothing done as 0% with no action or win", () => {
  openPanel(areas.map((area) => ({ ...area, habitsDone: 0 })));
  expect(screen.getByText("0 of 4 areas have progress. The rest are still available.")).toBeInTheDocument();
  const physical = screen.getByRole("heading", { name: "Physical" }).closest("li")!;
  expect(physical).toHaveTextContent("Not started");
  expect(physical).toHaveTextContent("0%");
  expect(physical).toHaveTextContent("0 of 6 done");
  expect(within(physical).queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByText("WIN")).not.toBeInTheDocument();
});

it("keeps 12 segments and uses one proportional fill past the cap", () => {
  const rerender = openPanel([{ ...areas[0], habitsDone: 5, habitsTotal: 12 }, ...areas.slice(1)]);
  const getBar = () => screen.getByRole("heading", { name: "Physical" }).closest("li")!
    .querySelector(`.${styles.segments}`)!;
  expect(getBar()).toHaveAttribute("aria-hidden", "true");
  expect(getBar().children).toHaveLength(12);
  expect(Array.from(getBar().children).map((segment) => segment.hasAttribute("data-fill"))).toEqual([
    true, true, true, true, true, false, false, false, false, false, false, false,
  ]);

  rerender([{ ...areas[0], habitsDone: 5, habitsTotal: 13 }, ...areas.slice(1)]);
  expect(getBar().children).toHaveLength(1);
  const getFill = () => getBar().querySelector<HTMLElement>(`.${styles.barFill}`)!;
  expect(parseFloat(getFill().style.width)).toBeCloseTo(38.46, 2);
  expect(screen.getByText("5 of 13 done")).toBeInTheDocument();

  rerender([{ ...areas[0], habitsDone: 1, habitsTotal: 201 }, ...areas.slice(1)]);
  expect(screen.getByText("0")).toHaveTextContent("0%");
  expect(parseFloat(getFill().style.width)).toBeGreaterThan(0);

  rerender(areas.map((area) => ({ ...area, habitsDone: 1, habitsTotal: 2 })));
  expect(screen.getByText("Every area has progress today.")).toBeInTheDocument();
});

it.each([
  ["Physical", "health"],
  ["Mental", "learning"],
  ["Financial", "work"],
  ["Spiritual", "mindset"],
])("opens the habit editor with %s's category selected and returns focus on dismissal", async (name, category) => {
  openPanel(areas.map((area) => ({ ...area, habitsDone: 0, habitsTotal: 0 })));
  const button = screen.getByRole("button", { name: `+ Add a habit in ${name}` });
  button.focus();
  fireEvent.click(button);
  const dialog = within(screen.getByRole("dialog", { name: "New habit" }));
  expect(dialog.getByRole("button", { name: category, pressed: true })).toBeInTheDocument();
  expect(dialog.getByRole("textbox", { name: "Name" })).toHaveFocus();

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(button).toHaveFocus());
});

it("creates a habit through the existing mutation and focuses a stable heading after saving", async () => {
  const fetch = vi.fn(async () => Response.json({ habit: { id: "budget" } }));
  vi.stubGlobal("fetch", fetch);
  openPanel();
  fireEvent.click(screen.getByRole("button", { name: "+ Add a habit in Financial" }));
  const dialog = within(screen.getByRole("dialog", { name: "New habit" }));
  fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), { target: { value: " Review budget " } });
  fireEvent.click(dialog.getByRole("button", { name: "Create" }));

  await waitFor(() => expect(screen.getByRole("heading", { name: "Four areas, one day." })).toHaveFocus());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith("/api/workspace/habits", expect.objectContaining({
    method: "POST",
    body: expect.stringContaining('"name":"Review budget"'),
  }));
  expect(fetch).toHaveBeenCalledWith("/api/workspace/habits", expect.objectContaining({
    body: expect.stringContaining('"category":"work"'),
  }));
});
