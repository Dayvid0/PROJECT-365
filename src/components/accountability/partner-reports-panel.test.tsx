// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ReportEntries } from "./partner-reports-panel";
import type { PartnerReportEntry } from "@/domain/partner-reports";

const entries: PartnerReportEntry[] = [
  {
    label: "Evening reading",
    color: "#237140",
    days: [1, 0.5, 0, "excused", null, 1, 0],
  },
];

it("renders the shared report exactly like the grid: header row, habit rows, grid icons and tones", () => {
  const { container } = render(<ReportEntries entries={entries} weekStart="2026-12-07" />);

  // Day header appears once, shared across rows — like the grid.
  expect(screen.getByText("Habit")).toBeInTheDocument();
  expect(screen.getByText("7")).toBeInTheDocument();
  expect(screen.getByText("13")).toBeInTheDocument();

  // Habit label present; the eliminated text-field format is gone.
  expect(screen.getByText("Evening reading")).toBeInTheDocument();
  expect(container.textContent).not.toContain("Progress history");
  expect(container.textContent).not.toContain("Latest check-in");
  expect(container.textContent).not.toContain("Quantity");
  expect(container.textContent).not.toContain("Alias:");

  // Grid icons: done tick, partial, missed, no-log dash.
  expect(container.textContent).toContain("✔");
  expect(container.textContent).toContain("◐");
  expect(container.textContent).toContain("✗");
  expect(container.textContent).toContain("–");

  // Done cells use the grid's own green done tone.
  const doneCells = [...container.querySelectorAll("[class*='gridDone']")];
  expect(doneCells.length).toBe(2);
  const partialCells = [...container.querySelectorAll("[class*='gridPartial']")];
  expect(partialCells.length).toBe(1);
});
