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

it("links records by picking a named record instead of typing an entity ID", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const goal: Goal = {
    id: "goal-1", userId: "goals-qa", title: "Build a 30-day journal streak", description: null,
    targetValue: 30, currentValue: 5, unit: "days", startDate: "2026-12-01", targetDate: null,
    status: "active", reviewNote: null, completedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z",
    milestones: [], links: [], progressHistory: [],
  };
  const habit = {
    id: "habit-1", name: "Morning pages", description: null, category: "mindset", order: 0,
    isActive: true, createdAt: "2026-01-01T00:00:00.000Z", color: "#8B5CF6", kind: "check_in",
    targetValue: null, unit: null, targetDurationSeconds: null,
  };
  const writes: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      return Response.json({
        link: { id: "link-1", goalId: "goal-1", entityType: "habit", entityId: "habit-1", label: null },
      }, { status: 201 });
    }
    if (path.includes("/api/workspace/goals")) return Response.json({ goals: [goal] });
    if (path.includes("/api/workspace/bootstrap")) return Response.json({ habits: [habit] });
    if (path.includes("/api/workspace/tasks")) return Response.json({ tasks: [], nextCursor: null });
    if (path.includes("/api/workspace/journal")) return Response.json({ entries: [] });
    if (path.includes("/api/workspace/finance/subscriptions")) return Response.json({ subscriptions: [] });
    if (path.includes("/api/workspace/finance/payment-methods")) return Response.json({ paymentMethods: [] });
    return Response.json({});
  }));
  render(<WorkspaceProvider userId="goals-qa"><QueryClientProvider client={client}><GoalsPage /></QueryClientProvider></WorkspaceProvider>);
  await screen.findByText("Build a 30-day journal streak");

  fireEvent.click(screen.getByText(/Linked records \(0\)/));
  expect(screen.queryByLabelText("Linked entity ID")).not.toBeInTheDocument();
  expect(screen.queryByPlaceholderText("Entity ID")).not.toBeInTheDocument();
  const picker = screen.getByLabelText("Record to link");
  const linkButton = screen.getByRole("button", { name: "Link" });
  expect(linkButton).toBeDisabled();

  // jsdom lacks pointer-capture/scroll APIs Radix Select relies on.
  Object.defineProperty(Element.prototype, "scrollIntoView", { value: () => undefined, configurable: true, writable: true });
  Object.defineProperty(picker, "hasPointerCapture", { value: () => false, configurable: true });
  Object.defineProperty(picker, "setPointerCapture", { value: () => undefined, configurable: true });
  Object.defineProperty(picker, "releasePointerCapture", { value: () => undefined, configurable: true });
  Object.defineProperty(picker, "scrollIntoView", { value: () => undefined, configurable: true });

  fireEvent.keyDown(picker, { key: "ArrowDown" });
  const option = await screen.findByRole("option", { name: "Morning pages" });
  fireEvent.click(option);
  await waitFor(() => expect(linkButton).not.toBeDisabled());
  fireEvent.click(linkButton);
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    path: "/api/workspace/goals/goal-1/links",
    body: { entityType: "habit", entityId: "habit-1", label: null },
  });
  cleanup();
  client.clear();
}, 15_000);
