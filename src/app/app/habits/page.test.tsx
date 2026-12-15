// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { Habit } from "@/domain/types";
import HabitsPage from "./page";

const mocks = vi.hoisted(() => ({
  habits: [] as Habit[],
  mutate: vi.fn(),
  openCreate: vi.fn(),
  openEdit: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  failNext: false,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/app/habits",
}));

vi.mock("@/lib/hooks/use-workspace", () => ({
  useHabits: () => ({
    user: { streakPolicy: "strict" },
    habits: mocks.habits,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useAnalytics: () => ({ data: undefined }),
  useUpdateHabit: () => ({ mutate: mocks.mutate }),
}));

vi.mock("@/lib/hooks/use-reading", () => ({
  useReadingBooks: () => ({ data: { books: [] } }),
}));

vi.mock("@/components/habits/habit-editor-dialog", () => ({
  HabitEditorDialog: () => null,
  useHabitEditor: () => ({
    openCreate: mocks.openCreate,
    openEdit: mocks.openEdit,
    dialogProps: {},
  }),
}));

vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

function habit(id: string, name: string, category: Habit["category"], order: number): Habit {
  return {
    id,
    name,
    description: null,
    category,
    order,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    color: "#22C55E",
    kind: "check_in",
    targetValue: null,
    unit: null,
    targetDurationSeconds: null,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <WorkspaceProvider userId="manage-test">
      <QueryClientProvider client={client}>
        <HabitsPage />
      </QueryClientProvider>
    </WorkspaceProvider>
  );
}

beforeEach(() => {
  mocks.habits = [
    habit("h1", "Sober", "health", 1),
    habit("h2", "Sleep at 11pm", "health", 2),
    habit("h3", "Meditate", "mindset", 3),
  ];
  mocks.mutate.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.failNext = false;
  mocks.mutate.mockImplementation((_vars: unknown, opts?: { onError?: (error: Error) => void }) => {
    if (mocks.failNext) {
      mocks.failNext = false;
      opts?.onError?.(new Error("network down"));
    }
  });
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

it("groups habits by category with derived counts", async () => {
  renderPage();
  expect(screen.getByRole("heading", { name: "Manage habits" })).toBeInTheDocument();
  expect(screen.getByText(/3 active · 0 on a streak/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "All 3" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Health 2" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Health" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Mindset" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Sober" })).toBeInTheDocument();
});

it("filters by search and shows the no-results state with clear", async () => {
  renderPage();
  const search = screen.getByLabelText("Search habits");
  fireEvent.change(search, { target: { value: "sob" } });
  await waitFor(() => expect(screen.queryByRole("link", { name: "Sleep at 11pm" })).not.toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Sober" })).toBeInTheDocument();

  fireEvent.change(search, { target: { value: "zzz" } });
  expect(await screen.findByText(/No habits match “zzz”/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  await waitFor(() => expect(screen.getByRole("link", { name: "Sleep at 11pm" })).toBeInTheDocument());
});

it("filters by category chip", async () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Mindset 1" }));
  await waitFor(() => expect(screen.queryByRole("link", { name: "Sober" })).not.toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Meditate" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Health" })).not.toBeInTheDocument();
});

it("archives optimistically and undo restores the habit", async () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Archive Sober" }));
  await waitFor(() => expect(screen.queryByRole("link", { name: "Sober" })).not.toBeInTheDocument());
  expect(mocks.mutate).toHaveBeenCalledWith({ habitId: "h1", isActive: false }, expect.anything());
  expect(screen.getByText(/2 active · 0 on a streak/)).toBeInTheDocument();

  const [, options] = mocks.toastSuccess.mock.calls.find(
    (call) => call[0] === "Archived “Sober”."
  ) ?? [];
  expect(options?.duration).toBe(8000);
  options?.action?.onClick();

  await waitFor(() => expect(screen.getByRole("link", { name: "Sober" })).toBeInTheDocument());
  expect(mocks.mutate).toHaveBeenCalledWith({ habitId: "h1", isActive: true });
  expect(screen.getByText(/3 active · 0 on a streak/)).toBeInTheDocument();
});

it("restores the habit and shows an error when archiving fails", async () => {
  renderPage();
  mocks.failNext = true;
  fireEvent.click(screen.getByRole("button", { name: "Archive Sober" }));
  await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Could not archive “Sober”."));
  expect(screen.getByRole("link", { name: "Sober" })).toBeInTheDocument();
});
