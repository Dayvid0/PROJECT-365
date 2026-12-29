// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type {
  JournalEntry,
  JournalLockStatus,
  JournalSettings,
  JournalYearSummary,
} from "@/domain/journal";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import JournalPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/journal" }));

const entry: JournalEntry = {
  id: "one",
  userId: "journal-qa",
  title: "A saved entry",
  body: "Original writing",
  entryDate: "2026-12-08",
  feeling: null,
  tags: ["work"],
  source: "manual",
  sourceWeekStart: null,
  createdAt: "2026-12-08T03:00:00.000Z",
  updatedAt: "2026-12-08T03:00:00.000Z",
};

let client: QueryClient;
let settingsState: JournalSettings;
let lockState: JournalLockStatus;
let summaryState: JournalYearSummary | null;
let writes: Array<{ path: string; method: string; payload: Record<string, unknown> }>;

function configureJournal(options: { hasPin: boolean; blurPreviews?: boolean }) {
  settingsState = {
    userId: entry.userId,
    hasPin: options.hasPin,
    pinFailedAttempts: 0,
    pinLockedUntil: null,
    lockTimeoutMinutes: 5,
    blurPreviews: options.blurPreviews ?? false,
    reminderTime: "20:00",
    reminderEnabled: false,
    timezone: null,
    freezesPerMonth: 1,
    shareStreakOnly: false,
    dismissedInsights: {},
    updatedAt: "2026-12-08T03:00:00.000Z",
  };
  lockState = {
    hasPin: options.hasPin,
    locked: false,
    lockTimeoutMinutes: 5,
    pinLockedUntil: null,
    pinFailedAttempts: 0,
  };
}

function summaryWithOnThisDay(): JournalYearSummary {
  return {
    year: new Date().getFullYear(),
    totalEntries: 1,
    totalWords: 2,
    activeDays: 1,
    currentStreak: 1,
    longestStreak: 1,
    topFeelings: [],
    averageEnergy: null,
    freezesUsedThisMonth: 0,
    freezesRemaining: 0,
    recentFreezeNotice: null,
    days: [],
    months: [],
    availableYears: [new Date().getFullYear()],
    weeklyMood: [],
    onThisDay: {
      id: entry.id,
      entryDate: entry.entryDate,
      title: entry.title!,
      preview: entry.body,
      wordCount: 2,
      feelings: [],
      energy: null,
      tags: [],
      isLocked: false,
      unlockAt: null,
    },
  };
}

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  writes = [];
  summaryState = null;
  configureJournal({ hasPin: false, blurPreviews: false });
  window.localStorage.clear();
  useWorkspaceUIStore.setState({ journalFocusMode: false });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const url = String(path);
      const method = (init?.method ?? "GET").toUpperCase();

      if (method === "PATCH" && url === "/api/workspace/journal/settings") {
        const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        writes.push({ path: url, method, payload });
        settingsState = { ...settingsState, ...payload };
        return Response.json({ settings: settingsState });
      }

      if (method === "POST" && url === "/api/workspace/journal/lock") {
        const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        writes.push({ path: url, method, payload });
        if (payload.action === "lock") {
          lockState = { ...lockState, locked: true };
          return Response.json({ ok: true, locked: true });
        }
        return Response.json({ ok: true });
      }

      if (method === "GET") {
        if (url === "/api/workspace/journal/settings") {
          return Response.json({ settings: settingsState });
        }
        if (url === "/api/workspace/journal/lock") {
          return Response.json({ ...lockState, status: lockState, lock: lockState });
        }
        if (url.startsWith("/api/workspace/journal/summary")) {
          return Response.json(summaryState ? { summary: summaryState } : { entries: [entry] });
        }
        if (url.startsWith(`/api/workspace/journal/${entry.id}?`)) {
          return Response.json({ entry, versions: [], attachments: [] });
        }
        if (url.startsWith("/api/workspace/journal/prompts")) {
          return Response.json({ prompts: [] });
        }
        if (url.startsWith("/api/workspace/journal/insights")) {
          return Response.json({ insights: [] });
        }
        return Response.json({ entries: [entry] });
      }

      return Response.json({});
    }),
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

function renderJournal() {
  return render(
    <WorkspaceProvider userId={entry.userId}>
      <QueryClientProvider client={client}>
        <JournalPage />
      </QueryClientProvider>
    </WorkspaceProvider>,
  );
}

function toolsRegion() {
  return screen.getByRole("region", { name: "Journal tools" });
}

function toolsBlurSwitch() {
  return within(toolsRegion()).getByRole("switch", { name: "Blur previews" });
}

async function openPrivacyDialog() {
  fireEvent.click(screen.getByRole("button", { name: /Privacy settings/ }));
  const dialog = await screen.findByRole("dialog", { name: "PIN & privacy settings" });
  await waitFor(() =>
    expect(within(dialog).getByRole("switch", { name: "Blur previews" })).toBeEnabled(),
  );
  return dialog;
}

async function closeDialog(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

/* -------------------------------------------------------------------------- */
/*                       Step 3: shared blur preview setting                  */
/* -------------------------------------------------------------------------- */

it("shares one persisted blur previews setting between the Tools toggle and Privacy dialog", async () => {
  renderJournal();
  await screen.findByRole("heading", { name: "Journal" });

  const toolsSwitch = toolsBlurSwitch();
  expect(toolsSwitch).toHaveAttribute("aria-checked", "false");
  expect(within(toolsRegion()).getByText("Off")).toBeVisible();

  fireEvent.click(toolsSwitch);
  await waitFor(() =>
    expect(writes).toContainEqual({
      path: "/api/workspace/journal/settings",
      method: "PATCH",
      payload: { blurPreviews: true },
    }),
  );
  await waitFor(() => expect(toolsBlurSwitch()).toHaveAttribute("aria-checked", "true"));
  expect(within(toolsRegion()).getByText("On")).toBeVisible();

  const dialog = await openPrivacyDialog();
  expect(within(dialog).getByRole("switch", { name: "Blur previews" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(within(dialog).getByText("On")).toBeVisible();

  fireEvent.click(within(dialog).getByRole("switch", { name: "Blur previews" }));
  await waitFor(() =>
    expect(
      writes.filter(
        (write) =>
          write.path === "/api/workspace/journal/settings" &&
          write.payload.blurPreviews === false,
      ),
    ).toHaveLength(1),
  );
  await waitFor(() =>
    expect(within(dialog).getByRole("switch", { name: "Blur previews" })).toHaveAttribute(
      "aria-checked",
      "false",
    ),
  );
  expect(within(dialog).getByText("Off")).toBeVisible();

  await closeDialog(dialog);
  expect(toolsBlurSwitch()).toHaveAttribute("aria-checked", "false");
});

it("blurs preview text only when On while the opened entry viewer stays readable", async () => {
  summaryState = summaryWithOnThisDay();
  renderJournal();
  await screen.findByRole("heading", { name: "Journal" });

  fireEvent.click(screen.getByRole("button", { name: "Browse entries" }));
  const offCard = await screen.findByRole("region", { name: "On this day" });
  const offTitle = within(offCard).getByText("A saved entry");
  const offPreview = within(offCard).getByText("Original writing");
  expect(offTitle).not.toHaveClass("blur-[5px]");
  expect(offPreview).not.toHaveClass("blur-[5px]");
  expect(offTitle).not.toHaveAttribute("tabindex");
  expect(offPreview).not.toHaveAttribute("tabindex");

  const browseDialog = screen.getByRole("dialog", { name: "Browse entries" });
  await closeDialog(browseDialog);

  fireEvent.click(toolsBlurSwitch());
  await waitFor(() => expect(toolsBlurSwitch()).toHaveAttribute("aria-checked", "true"));

  fireEvent.click(screen.getByRole("button", { name: "Browse entries" }));
  const onCard = await screen.findByRole("region", { name: "On this day" });
  const onTitle = within(onCard).getByText("A saved entry");
  const onPreview = within(onCard).getByText("Original writing");
  expect(onTitle).toHaveClass("blur-[5px]");
  expect(onPreview).toHaveClass("blur-[5px]");
  expect(onTitle).toHaveAttribute("tabindex", "0");
  expect(onPreview).toHaveAttribute("tabindex", "0");

  fireEvent.click(onTitle);
  const viewer = await screen.findByRole("dialog", { name: "A saved entry" });
  const viewerBody = await within(viewer).findByText("Original writing");
  expect(viewerBody).toBeVisible();
  expect(viewerBody).not.toHaveClass("blur-[5px]");
  expect(viewerBody).not.toHaveAttribute("tabindex");
});
