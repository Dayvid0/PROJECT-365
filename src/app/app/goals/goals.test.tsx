// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { Goal } from "@/domain/goals";
import GoalsPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/goals" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("retains goal input after validation or a failed write, and returns focus after save and cancel", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const note = "Keep this review note. ".repeat(75).trim();
  const title = "Practice for the next launch";
  let goals: Goal[] = [];
  const writes: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const payload = JSON.parse(String(init.body));
      writes.push(payload);
      if (writes.length === 1) return Response.json({ error: { message: "Could not save yet. Please retry." } }, { status: 503 });
      const goal: Goal = {
        ...payload, id: "goal-new", userId: "goals-qa", status: "active", completedAt: null,
        createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z",
        milestones: [], links: [], progressHistory: [],
      };
      goals = [goal];
      return Response.json({ goal }, { status: 201 });
    }
    return Response.json({ goals });
  }));
  render(<WorkspaceProvider userId="goals-qa"><QueryClientProvider client={client}><GoalsPage /></QueryClientProvider></WorkspaceProvider>);
  await screen.findByText("No goals yet");

  const opener = screen.getAllByRole("button", { name: "New goal" })[0]!;
  fireEvent.click(opener);
  const dialog = within(screen.getByRole("dialog", { name: "New goal" }));
  const field = (name: string) => dialog.getByLabelText(name, { exact: true });
  const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
  const submit = dialog.getByRole("button", { name: "Create goal" });
  fill("Title", title);
  fill("Review note", note);
  fill("Target value", "-2");
  fireEvent.click(submit);
  expect(dialog.getByRole("alert")).toHaveTextContent("Target value must be a whole number");
  expect(field("Target value")).toHaveFocus();
  expect(field("Target value")).toHaveAttribute("aria-invalid", "true");
  expect(field("Review note")).toHaveValue(note);
  expect(writes).toHaveLength(0);

  fill("Target value", "50");
  fireEvent.click(submit);
  expect(await dialog.findByRole("alert")).toHaveTextContent("Could not save yet. Please retry.");
  expect(field("Title")).toHaveValue(title);
  expect(field("Review note")).toHaveValue(note);
  fireEvent.click(submit);
  await screen.findByText(title);
  await waitFor(() => expect(opener).toHaveFocus());
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({ title, targetValue: 50, reviewNote: note });

  const edit = screen.getByRole("button", { name: "Edit" });
  fireEvent.click(edit);
  const editing = within(screen.getByRole("dialog", { name: "Edit goal" }));
  expect(editing.getByLabelText("Review note")).toHaveValue(note);
  fireEvent.click(editing.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(edit).toHaveFocus());
  expect(writes).toHaveLength(2);
  cleanup();
  client.clear();
}, 15_000);
