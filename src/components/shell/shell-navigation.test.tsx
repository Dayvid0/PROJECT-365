// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { WorkspaceNavigationProvider, useWorkspaceNavigation } from "@/components/providers/workspace-navigation";
import { WorkspaceUiScope } from "@/components/providers/workspace-ui-scope";
import { supportingNavigation } from "./app-navigation";
import { CompactNavigation } from "./shell-navigation";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", () => ({
  default: ({ onNavigate, ...props }: ComponentProps<"a"> & { onNavigate?: (event: { preventDefault: () => void }) => void }) => {
    const { href, children, className, ...anchor } = props;
    return <a href={href} className={className} aria-current={anchor["aria-current"]} aria-label={anchor["aria-label"]}
      onClick={(event) => {
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) return;
        let prevented = false;
        onNavigate?.({ preventDefault: () => { prevented = true; } });
        if (!prevented) push(href);
      }}>{children}</a>;
  },
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // JSDOM doesn't compute rectangles. Focus return normally excludes hidden openers.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{ width: 48, height: 48 }] as unknown as DOMRectList);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  push.mockClear();
});

function shell(
  pathname: string,
  discoveryEnabled = false,
  canModerate = false,
  ownerAvailable = false,
  options?: { userName?: string; userInitial?: string; onSignOut?: () => void }
) {
  return <WorkspaceUiScope>
    <div data-ethos-workspace data-ui-scope="workspace">
      <main tabIndex={-1} id="main-content">Current destination</main>
      <CompactNavigation pathname={pathname} moreSections={supportingNavigation(discoveryEnabled, canModerate).more}
        dueCount={2} ownerAvailable={ownerAvailable}
        userName={options?.userName} userInitial={options?.userInitial} onSignOut={options?.onSignOut} />
    </div>
  </WorkspaceUiScope>;
}

it("opens a named Plan dialog without navigating, scopes it outside the shell and restores focus", async () => {
  render(shell("/app/planner"));
  const trigger = screen.getByRole("button", { name: "Plan" });
  expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  expect(trigger).not.toHaveAttribute("aria-current");
  fireEvent.click(trigger);
  const node = await screen.findByRole("dialog", { name: "Plan" });
  expect(node).toHaveAttribute("data-ui-scope", "workspace");
  expect(node.closest("[data-ethos-workspace]")).toBeNull();
  expect(within(node).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    "/app/tasks", "/app/planner", "/app/focus",
  ]);
  expect(within(node).getByRole("link", { name: "Planner" })).toHaveAttribute("aria-current", "page");
  expect(push).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement ?? node, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("does not call a section parent the current detail page, and moves focus on a committed leaf switch", async () => {
  const view = render(shell("/app/tasks/a-task"));
  fireEvent.click(screen.getByRole("button", { name: "Plan" }));
  const dialog = await screen.findByRole("dialog", { name: "Plan" });
  expect(within(dialog).getByRole("link", { name: "Tasks" })).not.toHaveAttribute("aria-current");
  fireEvent.click(within(dialog).getByRole("link", { name: "Focus" }), { ctrlKey: true });
  expect(dialog).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("link", { name: "Focus" }));
  expect(push).toHaveBeenCalledExactlyOnceWith("/app/focus");
  view.rerender(shell("/app/focus"));
  await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
});

it("keeps More's gated links and notification count truthful", async () => {
  const view = render(shell("/app/journal"));
  const trigger = screen.getByRole("button", { name: "More" });
  expect(trigger).toHaveAccessibleDescription("2 due notifications");
  fireEvent.click(trigger);
  const more = within(await screen.findByRole("dialog", { name: "More" }));
  expect(more.getByRole("link", { name: "Journal" })).toHaveAttribute("aria-current", "page");
  expect(more.getByRole("link", { name: "Notifications, 2 due" })).toHaveAttribute("href", "/app/notifications");
  for (const name of ["Discover", "Moderation", "Owner dashboard"]) expect(more.queryByRole("link", { name })).toBeNull();
  view.rerender(shell("/app/journal", true, true, true));
  for (const name of ["Discover", "Moderation", "Owner dashboard"]) expect(more.getByRole("link", { name })).toBeInTheDocument();
});

it("highlights More on Reading, renders identity header, sections in order, and wires Sign out in the More sheet", async () => {
  const onSignOut = vi.fn();
  render(shell("/app/reading", false, false, false, { userName: "Dayvid", userInitial: "D", onSignOut }));
  const trigger = screen.getByRole("button", { name: "More" });
  expect(trigger).toHaveAttribute("data-active", "section");
  fireEvent.click(trigger);
  const dialog = await screen.findByRole("dialog", { name: "More" });
  const more = within(dialog);
  expect(more.getByText("Dayvid")).toBeInTheDocument();
  expect(more.getByText("Your workspace")).toBeInTheDocument();
  expect(more.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
    "Grow", "Review", "Community", "Utilities",
  ]);
  expect(more.getByRole("link", { name: "Reading" })).toHaveAttribute("aria-current", "page");
  const signOutButton = more.getByRole("button", { name: "Sign out" });
  fireEvent.click(signOutButton);
  expect(onSignOut).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("hands dismissal to the leave guard with the original sheet trigger and does not push until approved", async () => {
  const leave = vi.fn<(proceed: () => void, opener?: HTMLElement) => void>();
  function RegisterGuard() {
    const navigation = useWorkspaceNavigation();
    // The consumer registers during an editor session, not on render.
    return <button onClick={() => navigation?.register(leave)}>Make draft</button>;
  }
  render(<WorkspaceNavigationProvider><RegisterGuard />{shell("/app/journal")}</WorkspaceNavigationProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Make draft" }));
  const trigger = screen.getByRole("button", { name: "Plan" });
  fireEvent.click(trigger);
  const plan = within(await screen.findByRole("dialog", { name: "Plan" }));
  fireEvent.click(plan.getByRole("link", { name: "Tasks" }));
  expect(leave).toHaveBeenCalledExactlyOnceWith(expect.any(Function), trigger);
  expect(push).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  leave.mock.calls[0]?.[0]();
  expect(push).toHaveBeenCalledExactlyOnceWith("/app/tasks", { scroll: undefined });
});

it("scopes a late-mounted toaster without CSS.supports and clears it on workspace exit", async () => {
  vi.stubGlobal("CSS", {});
  const view = render(<><div data-ethos-toast-host /><WorkspaceUiScope>{null}</WorkspaceUiScope></>);
  const host = view.container.querySelector("[data-ethos-toast-host]");
  const viewport = document.createElement("ol");
  viewport.setAttribute("data-sonner-toaster", "");
  host?.append(viewport);
  await waitFor(() => expect(viewport).toHaveAttribute("data-ui-scope", "workspace"));
  view.rerender(<><div data-ethos-toast-host />{null}</>);
  expect(host?.firstElementChild).toBe(viewport);
  expect(viewport).not.toHaveAttribute("data-ui-scope");
});
