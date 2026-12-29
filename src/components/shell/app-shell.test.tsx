// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { WorkspaceNavigationProvider } from "@/components/providers/workspace-navigation";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import { AppShell } from "./app-shell";

const { push, signOut } = vi.hoisted(() => ({ push: vi.fn(), signOut: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/app/journal",
  useRouter: () => ({ push }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
    ...anchor
  }: ComponentProps<"a"> & { href: string }) => (
    <a href={href} className={className} aria-current={anchor["aria-current"]}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/hooks/use-workspace", () => ({
  useBootstrap: () => ({ data: undefined }),
  useOnlineStatus: () => true,
}));
vi.mock("@/lib/hooks/use-reminder-center", () => ({
  useReminderCenter: () => ({ dueCount: 0 }),
}));
vi.mock("@/lib/hooks/use-sign-out", () => ({
  useSignOut: () => signOut,
}));
vi.mock("@/components/today/due-nudge-toaster", () => ({
  DueNudgeToaster: () => null,
}));
vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: () => null,
}));

beforeEach(() => {
  useWorkspaceUIStore.setState({ journalFocusMode: false });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  push.mockClear();
  signOut.mockClear();
});

function renderShell() {
  return render(
    <WorkspaceProvider userId="shell-user">
      <WorkspaceNavigationProvider>
        <AppShell
          displayName="Dayvid"
          isOwner={false}
          discoveryEnabled={false}
          canModerate={false}
        >
          <div>Journal page content</div>
        </AppShell>
      </WorkspaceNavigationProvider>
    </WorkspaceProvider>,
  );
}

it("hides global rail, top bar, and compact navigation while journal focus mode is active and restores them on exit", () => {
  const view = renderShell();

  expect(screen.getByRole("complementary", { name: "Workspace rail" })).toBeInTheDocument();
  expect(screen.getByRole("banner")).toBeInTheDocument();
  expect(screen.getAllByRole("navigation", { name: "Workspace navigation" })).toHaveLength(2);
  expect(screen.getByText("Journal page content")).toBeInTheDocument();
  expect(view.container.querySelector("[data-journal-focus]")).toBeNull();

  act(() => {
    useWorkspaceUIStore.getState().setJournalFocusMode(true);
  });

  expect(screen.queryByRole("complementary", { name: "Workspace rail" })).not.toBeInTheDocument();
  expect(screen.queryByRole("banner")).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).not.toBeInTheDocument();
  expect(screen.getByText("Journal page content")).toBeInTheDocument();
  expect(view.container.querySelector("[data-journal-focus]")).not.toBeNull();

  act(() => {
    useWorkspaceUIStore.getState().setJournalFocusMode(false);
  });

  expect(screen.getByRole("complementary", { name: "Workspace rail" })).toBeInTheDocument();
  expect(screen.getByRole("banner")).toBeInTheDocument();
  expect(screen.getAllByRole("navigation", { name: "Workspace navigation" })).toHaveLength(2);
  expect(screen.getByText("Journal page content")).toBeInTheDocument();
  expect(view.container.querySelector("[data-journal-focus]")).toBeNull();
});
