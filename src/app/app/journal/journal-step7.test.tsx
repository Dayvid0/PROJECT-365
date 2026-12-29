// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { JournalEntryViewer } from "@/components/journal/journal-panels";
import { JournalWeeklyImportDialog } from "@/components/journal/journal-weekly-import-dialog";
import { formatEntryDateKey } from "@/components/journal/journal-future";
import type {
  JournalEntry,
  JournalEntryPreview,
  JournalLockStatus,
  JournalSettings,
  JournalSource,
  JournalYearSummary,
} from "@/domain/journal";
import type { WeeklyReview } from "@/domain/types";
import {
  formatWeeklyReviewSnapshot,
  shiftWeekStart,
  weekEndFor,
  weekStartFor,
  type WeeklyReviewWeek,
} from "@/domain/weekly-review";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import JournalPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/journal" }));

const USER_ID = "journal-qa";
const CURRENT_WEEK = weekStartFor(new Date().toISOString().slice(0, 10));
const PREVIOUS_WEEK = shiftWeekStart(CURRENT_WEEK, -1);

interface RecordedRequest {
  path: string;
  method: string;
  payload: Record<string, unknown> | null;
}

function makeReview(
  weekStart: string,
  overrides: Partial<WeeklyReview> = {},
): WeeklyReview {
  const weekEnd = weekEndFor(weekStart);
  const previousWeekStart = shiftWeekStart(weekStart, -1);
  const previousWeekEnd = weekEndFor(previousWeekStart);
  return {
    weekStart,
    weekEnd,
    previousWeekStart,
    previousWeekEnd,
    current: {
      scheduled: 4,
      completed: 2,
      partial: 1,
      missed: 1,
      completionRate: 0.5,
    },
    previous: {
      scheduled: 4,
      completed: 1,
      partial: 1,
      missed: 2,
      completionRate: 0.25,
    },
    delta: 25,
    habits: [
      {
        habitId: "habit-1",
        name: "Morning walk",
        color: "#7C5CFC",
        current: {
          scheduled: 4,
          completed: 2,
          partial: 1,
          missed: 1,
          completionRate: 0.5,
        },
        previous: {
          scheduled: 4,
          completed: 1,
          partial: 1,
          missed: 2,
          completionRate: 0.25,
        },
        delta: 25,
      },
    ],
    contextNotes: [
      {
        habitId: "habit-1",
        habitName: "Morning walk",
        date: weekStart,
        note: "Felt steady.",
      },
    ],
    note: "Keep the week small.",
    generatedAt: "2026-03-08T09:00:00.000Z",
    ...overrides,
  };
}

function makeEntry(
  overrides: Partial<JournalEntry> & { id: string },
): JournalEntry {
  return {
    userId: USER_ID,
    entryDate: CURRENT_WEEK,
    title: null,
    body: "",
    bodyPlain: "",
    feeling: null,
    tags: [],
    source: "manual",
    sourceWeekStart: null,
    createdAt: "2026-12-29T03:00:00.000Z",
    updatedAt: "2026-12-29T03:00:00.000Z",
    ...overrides,
  };
}

function makePreview(entry: JournalEntry): JournalEntryPreview {
  return {
    id: entry.id,
    entryDate: entry.entryDate,
    title: entry.title ?? "Untitled entry",
    preview: entry.bodyPlain ?? entry.body,
    wordCount: 3,
    feelings: [],
    feelingIntensity: null,
    energy: null,
    tags: entry.tags,
    isStarred: false,
    isOneLine: false,
    isDraft: false,
    isLocked: false,
    unlockAt: null,
    updatedAt: entry.updatedAt,
    source: entry.source,
    sourceWeekStart: entry.sourceWeekStart,
  };
}

function makeSummary(): JournalYearSummary {
  const year = new Date().getFullYear();
  return {
    year,
    totalEntries: 0,
    totalWords: 0,
    activeDays: 0,
    currentStreak: 0,
    longestStreak: 0,
    topFeelings: [],
    averageEnergy: null,
    freezesUsedThisMonth: 0,
    freezesRemaining: 0,
    recentFreezeNotice: null,
    days: [],
    months: [],
    availableYears: [year],
    weeklyMood: [],
    onThisDay: null,
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

let client: QueryClient;
let requests: RecordedRequest[];
let entries: JournalEntry[];
let archiveItems: JournalEntryPreview[];
let storedWeeks: WeeklyReviewWeek[];
let reviews: Record<string, WeeklyReview>;
let reviewFailures: Set<string>;
let reviewGate: { promise: Promise<void>; resolve: () => void } | null;
let importResponder:
  | ((payload: Record<string, unknown>) => Response | Promise<Response>)
  | null;
let detailsEntries: Record<string, JournalEntry>;
let summaryState: JournalYearSummary;
let settingsState: JournalSettings;
let lockState: JournalLockStatus;

function installFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const payload =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : null;
      if (method !== "GET") {
        requests.push({ path: url, method, payload });
      }

      if (method === "POST" && url === "/api/workspace/journal/import-weekly") {
        if (importResponder) return importResponder(payload ?? {});
        return Response.json({ error: { message: "No import responder set." } }, { status: 500 });
      }

      if (method === "GET") {
        if (url === "/api/workspace/journal/lock") {
          return Response.json({
            ...lockState,
            status: lockState,
            lock: lockState,
          });
        }
        if (url === "/api/workspace/journal/settings") {
          return Response.json({ settings: settingsState });
        }
        if (url.startsWith("/api/workspace/journal/summary")) {
          return Response.json({ summary: summaryState });
        }
        if (url.startsWith("/api/workspace/journal/archive")) {
          return Response.json({
            items: archiveItems,
            totalMatching: archiveItems.length,
            draftCount: 0,
            facets: {
              feelings: [],
              tags: [],
              influences: [],
              months: [],
            },
            nextCursor: null,
          });
        }
        if (url === "/api/workspace/journal/letters") {
          return Response.json({ sealed: [], due: [] });
        }
        if (url.startsWith("/api/workspace/journal/prompts")) {
          return Response.json({ prompts: [] });
        }
        if (url.startsWith("/api/workspace/journal/insights")) {
          return Response.json({ insights: [] });
        }
        const detailsMatch = /^\/api\/workspace\/journal\/([^/?]+)\?details=1$/.exec(url);
        if (detailsMatch) {
          const id = decodeURIComponent(detailsMatch[1]!);
          const entry =
            detailsEntries[id] ?? entries.find((candidate) => candidate.id === id);
          if (!entry) {
            return Response.json(
              { error: { message: "Journal entry not found." } },
              { status: 404 },
            );
          }
          return Response.json({ entry, versions: [], attachments: [] });
        }
        if (url.startsWith("/api/workspace/weekly-review?list=weeks")) {
          return Response.json({ weeks: storedWeeks });
        }
        if (url.startsWith("/api/workspace/weekly-review?week=")) {
          if (reviewGate) await reviewGate.promise;
          const week = decodeURIComponent(url.split("?week=")[1] ?? "");
          if (reviewFailures.has(week)) {
            return Response.json(
              { error: { message: "Weekly review unavailable." } },
              { status: 503 },
            );
          }
          return Response.json({ review: reviews[week] ?? makeReview(week) });
        }
        if (url === "/api/workspace/journal" || url.startsWith("/api/workspace/journal?")) {
          return Response.json({ entries });
        }
        if (url === "/api/workspace/goals") {
          return Response.json({ goals: [] });
        }
        if (url === "/api/workspace/habits") {
          return Response.json({ habits: [] });
        }
        return Response.json({ entries: [] });
      }

      return Response.json({ ok: true });
    }),
  );
}

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  requests = [];
  entries = [];
  archiveItems = [];
  storedWeeks = [];
  reviews = {};
  reviewFailures = new Set();
  reviewGate = null;
  importResponder = null;
  detailsEntries = {};
  summaryState = makeSummary();
  settingsState = {
    userId: USER_ID,
    hasPin: false,
    pinFailedAttempts: 0,
    pinLockedUntil: null,
    lockTimeoutMinutes: 5,
    blurPreviews: false,
    reminderTime: "20:00",
    reminderEnabled: false,
    timezone: null,
    freezesPerMonth: 1,
    shareStreakOnly: false,
    dismissedInsights: {},
    updatedAt: "2026-12-08T03:00:00.000Z",
  };
  lockState = {
    hasPin: false,
    locked: false,
    lockTimeoutMinutes: 5,
    pinLockedUntil: null,
    pinFailedAttempts: 0,
  };
  window.localStorage.clear();
  useWorkspaceUIStore.setState({ journalFocusMode: false });
  installFetch();
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

function renderDialog(overrides?: {
  entries?: JournalEntry[];
  onOpenEntry?: (entryId: string) => void;
}) {
  return render(
    <WorkspaceProvider userId={USER_ID}>
      <QueryClientProvider client={client}>
        <JournalWeeklyImportDialog
          userId={USER_ID}
          open
          onOpenChange={vi.fn()}
          entries={overrides?.entries ?? []}
          onOpenEntry={overrides?.onOpenEntry ?? vi.fn()}
        />
      </QueryClientProvider>
    </WorkspaceProvider>,
  );
}

function renderPage() {
  return render(
    <WorkspaceProvider userId={USER_ID}>
      <QueryClientProvider client={client}>
        <JournalPage />
      </QueryClientProvider>
    </WorkspaceProvider>,
  );
}

async function openImportDialog() {
  fireEvent.click(
    await screen.findByRole("button", { name: /Import weekly review/ }),
  );
  return screen.findByRole("dialog", { name: "Import from weekly review" });
}

describe("weekly review import dialog week list and preview", () => {
  it("lists stored-note weeks alongside recent Mondays and labels note presence", async () => {
    storedWeeks = [{ weekStart: CURRENT_WEEK, hasNote: true }];
    reviews[CURRENT_WEEK] = makeReview(CURRENT_WEEK);
    renderDialog();

    const dialog = await screen.findByRole("dialog", {
      name: "Import from weekly review",
    });
    expect(
      await within(dialog).findByText("Weeks with a saved note are labelled in the list."),
    ).toBeInTheDocument();

    const select = within(dialog).getByLabelText("Week commencing") as HTMLSelectElement;
    const options = Array.from(select.options);
    expect(select.value).toBe(CURRENT_WEEK);
    expect(options).toHaveLength(53);
    expect(options[0]!.value).toBe(CURRENT_WEEK);
    expect(options[0]!.textContent).toContain("Saved note");
    expect(options[1]!.value).toBe(PREVIOUS_WEEK);
    expect(options[1]!.textContent).toContain("No saved note");
  });

  it("still offers recent Mondays with helper copy when no saved notes exist", async () => {
    storedWeeks = [];
    renderDialog();

    const dialog = await screen.findByRole("dialog", {
      name: "Import from weekly review",
    });
    expect(
      await within(dialog).findByText(/No saved weekly notes yet/),
    ).toBeInTheDocument();
    const select = within(dialog).getByLabelText("Week commencing") as HTMLSelectElement;
    expect(select.options).toHaveLength(53);
    expect(select.options[0]!.value).toBe(CURRENT_WEEK);
  });

  it("shows a loading state while the preview loads", async () => {
    const gate = deferred();
    reviewGate = gate;
    renderDialog();

    const dialog = await screen.findByRole("dialog", {
      name: "Import from weekly review",
    });
    expect(
      await within(dialog).findByText("Loading weekly review preview…"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Import frozen copy" }),
    ).toBeDisabled();

    gate.resolve();
    expect(await within(dialog).findByText("Morning walk")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Import frozen copy" }),
    ).toBeEnabled();
  });

  it("shows a preview error with Retry and recovers", async () => {
    reviewFailures.add(CURRENT_WEEK);
    renderDialog();

    const dialog = await screen.findByRole("dialog", {
      name: "Import from weekly review",
    });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Could not load this weekly review.",
    );
    expect(
      within(dialog).getByRole("button", { name: "Import frozen copy" }),
    ).toBeDisabled();

    reviewFailures.delete(CURRENT_WEEK);
    fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    expect(await within(dialog).findByText("Morning walk")).toBeInTheDocument();
  });
});

describe("weekly review import dialog actions", () => {
  it("imports the exact preview snapshot, closes, and opens the created entry in the viewer", async () => {
    reviews[CURRENT_WEEK] = makeReview(CURRENT_WEEK);
    const snapshot = formatWeeklyReviewSnapshot(reviews[CURRENT_WEEK]!);
    const importedEntry = makeEntry({
      id: "imported-week",
      title: `Weekly reflection (${CURRENT_WEEK})`,
      body: snapshot,
      bodyPlain: snapshot,
      tags: ["weekly-review"],
      source: "weekly_review",
      sourceWeekStart: CURRENT_WEEK,
    });
    detailsEntries[importedEntry.id] = importedEntry;
    importResponder = () =>
      Response.json({ entry: importedEntry, alreadyImported: false }, { status: 201 });

    renderPage();
    const dialog = await openImportDialog();
    expect(await within(dialog).findByText("Morning walk")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Import frozen copy" }));

    await waitFor(() =>
      expect(
        requests.find((request) => request.path === "/api/workspace/journal/import-weekly"),
      ).toEqual({
        path: "/api/workspace/journal/import-weekly",
        method: "POST",
        payload: { weekStart: CURRENT_WEEK, snapshot },
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Import from weekly review" }),
      ).not.toBeInTheDocument(),
    );

    const viewer = await screen.findByRole("dialog", {
      name: `Weekly reflection (${CURRENT_WEEK})`,
    });
    expect(
      await within(viewer).findByText(`Weekly review · week of ${formatEntryDateKey(CURRENT_WEEK)}`),
    ).toBeInTheDocument();
    expect(within(viewer).getByText(/Weekly review — week of/)).toBeInTheDocument();
  });

  it("offers to open an existing import instead of re-importing or overwriting it", async () => {
    const existingBody = "ORIGINAL IMPORTED BODY";
    const existing = makeEntry({
      id: "existing-weekly",
      title: `Weekly reflection (${CURRENT_WEEK})`,
      body: existingBody,
      bodyPlain: existingBody,
      tags: ["weekly-review"],
      source: "weekly_review",
      sourceWeekStart: CURRENT_WEEK,
    });
    entries = [existing];
    detailsEntries[existing.id] = existing;
    reviews[CURRENT_WEEK] = makeReview(CURRENT_WEEK);
    renderPage();

    const dialog = await openImportDialog();
    expect(
      await within(dialog).findByText(/This week is already imported/),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Import frozen copy" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Open existing entry" }),
    );

    const viewer = await screen.findByRole("dialog", {
      name: `Weekly reflection (${CURRENT_WEEK})`,
    });
    expect(await within(viewer).findByText(existingBody)).toBeInTheDocument();
    expect(
      requests.some((request) => request.path === "/api/workspace/journal/import-weekly"),
    ).toBe(false);
  });

  it("shows an inline import error, preserves the selected week, and retries", async () => {
    const onOpenEntry = vi.fn();
    reviews[CURRENT_WEEK] = makeReview(CURRENT_WEEK);
    reviews[PREVIOUS_WEEK] = makeReview(PREVIOUS_WEEK, {
      note: "Previous week note.",
    });
    const importedEntry = makeEntry({
      id: "retry-import",
      title: `Weekly reflection (${PREVIOUS_WEEK})`,
      body: formatWeeklyReviewSnapshot(reviews[PREVIOUS_WEEK]!),
      bodyPlain: formatWeeklyReviewSnapshot(reviews[PREVIOUS_WEEK]!),
      source: "weekly_review",
      sourceWeekStart: PREVIOUS_WEEK,
    });
    let attempts = 0;
    importResponder = () => {
      attempts += 1;
      if (attempts === 1) {
        return Response.json(
          { error: { message: "Import failed." } },
          { status: 503 },
        );
      }
      return Response.json(
        { entry: importedEntry, alreadyImported: false },
        { status: 201 },
      );
    };
    renderDialog({ onOpenEntry });

    const dialog = await screen.findByRole("dialog", {
      name: "Import from weekly review",
    });
    const select = within(dialog).getByLabelText("Week commencing") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: PREVIOUS_WEEK } });
    expect(await within(dialog).findByText("Previous week note.")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Import frozen copy" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Import failed.",
    );
    expect(select.value).toBe(PREVIOUS_WEEK);

    fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(onOpenEntry).toHaveBeenCalledWith(importedEntry.id));
    expect(attempts).toBe(2);
    expect(
      requests.filter((request) => request.path === "/api/workspace/journal/import-weekly"),
    ).toEqual([
      {
        path: "/api/workspace/journal/import-weekly",
        method: "POST",
        payload: {
          weekStart: PREVIOUS_WEEK,
          snapshot: formatWeeklyReviewSnapshot(reviews[PREVIOUS_WEEK]!),
        },
      },
      {
        path: "/api/workspace/journal/import-weekly",
        method: "POST",
        payload: {
          weekStart: PREVIOUS_WEEK,
          snapshot: formatWeeklyReviewSnapshot(reviews[PREVIOUS_WEEK]!),
        },
      },
    ]);
  });
});

describe("weekly review source labels", () => {
  it("labels weekly-review archive rows and leaves manual rows unlabelled", async () => {
    const label = `Weekly review · week of ${formatEntryDateKey(CURRENT_WEEK)}`;
    const weeklyEntry = makeEntry({
      id: "weekly-row",
      title: `Weekly reflection (${CURRENT_WEEK})`,
      body: "Frozen snapshot body",
      bodyPlain: "Frozen snapshot body",
      tags: ["weekly-review"],
      source: "weekly_review",
      sourceWeekStart: CURRENT_WEEK,
    });
    const manualEntry = makeEntry({
      id: "manual-row",
      title: "Manual note",
      body: "Manual body",
      bodyPlain: "Manual body",
    });
    entries = [weeklyEntry, manualEntry];
    archiveItems = [makePreview(weeklyEntry), makePreview(manualEntry)];
    summaryState = {
      ...makeSummary(),
      months: [
        {
          month: CURRENT_WEEK.slice(0, 7),
          entries: 2,
          words: 4,
          activeDays: 2,
          topFeeling: null,
          averageEnergy: null,
          count: 2,
          dominantFeeling: null,
          topTags: [],
        },
      ],
    };
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
    const browseDialog = await screen.findByRole("dialog", { name: "Browse entries" });
    const weeklyRow = (
      await within(browseDialog).findByText(`Weekly reflection (${CURRENT_WEEK})`)
    ).closest("button")!;
    const manualRow = within(browseDialog).getByText("Manual note").closest("button")!;

    expect(within(weeklyRow).getByText(label)).toBeInTheDocument();
    expect(within(manualRow).queryByText(label)).not.toBeInTheDocument();
  });

  it("shows the source label in the viewer only for weekly-review entries", async () => {
    const label = `Weekly review · week of ${formatEntryDateKey(CURRENT_WEEK)}`;
    const weeklyEntry = makeEntry({
      id: "weekly-viewer",
      title: `Weekly reflection (${CURRENT_WEEK})`,
      body: "Frozen snapshot body",
      bodyPlain: "Frozen snapshot body",
      source: "weekly_review",
      sourceWeekStart: CURRENT_WEEK,
    });
    const manualEntry = makeEntry({
      id: "manual-viewer",
      title: "Manual note",
      body: "Plain manual body",
      bodyPlain: "Plain manual body",
      source: "manual" as JournalSource,
    });
    detailsEntries[weeklyEntry.id] = weeklyEntry;
    detailsEntries[manualEntry.id] = manualEntry;

    const first = render(
      <WorkspaceProvider userId={USER_ID}>
        <QueryClientProvider client={client}>
          <JournalEntryViewer
            userId={USER_ID}
            entryId={weeklyEntry.id}
            open
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>
      </WorkspaceProvider>,
    );
    const weeklyViewer = await screen.findByRole("dialog", {
      name: `Weekly reflection (${CURRENT_WEEK})`,
    });
    expect(await within(weeklyViewer).findByText(label)).toBeInTheDocument();
    first.unmount();

    render(
      <WorkspaceProvider userId={USER_ID}>
        <QueryClientProvider client={client}>
          <JournalEntryViewer
            userId={USER_ID}
            entryId={manualEntry.id}
            open
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>
      </WorkspaceProvider>,
    );
    const manualViewer = await screen.findByRole("dialog", { name: "Manual note" });
    expect(await within(manualViewer).findByText("Plain manual body")).toBeInTheDocument();
    expect(within(manualViewer).queryByText(label)).not.toBeInTheDocument();
  });
});
