// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { JournalEntry } from "@/domain/journal";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import JournalPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/journal" }));

const entry: JournalEntry = {
  id: "one", userId: "journal-qa", title: "A saved entry", body: "Original writing",
  entryDate: "2026-12-08", feeling: null, tags: ["work"], source: "manual", sourceWeekStart: null,
  createdAt: "2026-12-08T03:00:00.000Z", updatedAt: "2026-12-08T03:00:00.000Z",
};

let client: QueryClient;
let failWrite: boolean;
let conflictWrite: boolean;
let writes: Array<{ path: string; payload: Record<string, unknown> }>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  failWrite = false;
  conflictWrite = false;
  writes = [];
  window.localStorage.clear();
  useWorkspaceUIStore.setState({ journalFocusMode: false });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      if (failWrite) return Response.json({ error: { message: "Try again when connected." } }, { status: 503 });
      if (conflictWrite) {
        return Response.json(
          {
            error: { code: "VERSION_CONFLICT", message: "Journal entry changed on another device." },
            code: "VERSION_CONFLICT",
            serverEntry: { ...entry, body: "Server copy of the entry", version: 9 },
          },
          { status: 409 },
        );
      }
      const id = init.method === "PATCH" ? decodeURIComponent(path.split("/").pop() ?? "new") : "new";
      const version = typeof payload.version === "number" ? payload.version + 1 : 1;
      return Response.json({ entry: { ...entry, ...payload, id, version, tags: ["work", "next"] } });
    }
    return Response.json({ entries: [entry] });
  }));
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

async function showJournal() {
  render(
    <WorkspaceProvider userId={entry.userId}>
      <QueryClientProvider client={client}><JournalPage /></QueryClientProvider>
    </WorkspaceProvider>,
  );
  // Saved entries now live in the Browse entries slide-over on desktop.
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  return screen.findByText("A saved entry").then((titleEl) => titleEl.closest("button")!);
}

function openSavedEntryFromBrowse() {
  if (!screen.queryByText("A saved entry")) {
    fireEvent.click(screen.getByRole("button", { name: "Browse entries" }));
  }
  fireEvent.click(screen.getByText("A saved entry").closest("button")!);
}

function field(name: string) { return screen.getByLabelText(name, { exact: true }); }
function fill(name: string, value: string) { fireEvent.change(field(name), { target: { value } }); }
// The Tools header is also a live `role="status"`; scope to the composer form.
function composerStatus() {
  return within(screen.getByRole("form")).getByRole("status");
}

it("opens a saved entry clean and tracks each field independently against the baseline", async () => {
  fireEvent.click(await showJournal());
  expect(composerStatus()).toHaveTextContent("Saved");
  const save = screen.getByRole("button", { name: "Save changes" });
  expect(save).toBeDisabled();

  for (const [label, next, previous] of [
    ["Entry title", "A new title", entry.title!], ["Journal entry", "Different writing", entry.body],
    ["Date", "2026-12-09", entry.entryDate], ["Tags (comma separated)", "work, next", "work"],
  ] as const) {
    fill(label, next);
    // Published edits are local-only: never autosaved, amber once mirrored.
    await waitFor(
      () => expect(composerStatus()).toHaveTextContent("Saved on this device only — not published"),
      { timeout: 3000 },
    );
    expect(save).toBeEnabled();
    fill(label, previous);
    expect(save).toBeDisabled();
    await waitFor(() => expect(composerStatus()).toHaveTextContent("Saved"), { timeout: 3000 });
  }
  expect(writes).toEqual([]);
});

it("retains every field and history filter on Keep editing or save failure, then saves and switches", async () => {
  const history = await showJournal();
  const draft = { "Entry title": "Draft title", "Journal entry": "Private draft", "Date": "2026-12-10", "Tags (comma separated)": "Work, next" };
  for (const [name, value] of Object.entries(draft)) fill(name, value);
  fill("Search journal", "saved");
  await screen.findByText("A saved entry");
  await waitFor(() => expect(window.location.search).toContain("q=saved"));
  const openHistory = () => openSavedEntryFromBrowse();
  const prompt = () => within(screen.getByRole("dialog", { name: "Unsaved journal changes" }));
  openHistory();
  fireEvent.click(prompt().getByRole("button", { name: "Keep editing" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  for (const [name, value] of Object.entries(draft)) expect(field(name)).toHaveValue(value);
  // Draft autosave (`isDraft: true`) is expected for a new-entry session; what
  // must NOT have happened yet is an explicit save/publish.
  expect(writes.filter((write) => write.payload.isDraft !== true)).toEqual([]);

  failWrite = true;
  openHistory();
  fireEvent.click(prompt().getByRole("button", { name: "Save" }));
  expect(await prompt().findByRole("alert")).toHaveTextContent("Try again when connected.");
  expect(prompt().getByRole("button", { name: "Keep editing" })).toHaveFocus();
  for (const [name, value] of Object.entries(draft)) expect(field(name)).toHaveValue(value);
  fireEvent.click(prompt().getByRole("button", { name: "Keep editing" }));
  fireEvent.click(screen.getByRole("button", { name: "Browse entries" }));
  expect(field("Search journal")).toHaveValue("saved");

  failWrite = false;
  fireEvent.click(screen.getByText("A saved entry").closest("button")!);
  fireEvent.click(prompt().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(field("Entry title")).toHaveValue(entry.title);
  // Draft autosave (`isDraft: true`) may interleave with the explicit saves in
  // a new-entry session; the two explicit publishes keep their exact payload.
  expect(writes.filter((write) => write.payload.isDraft !== true)).toEqual(
    Array(2).fill({ path: "/api/workspace/journal", payload: {
      entryDate: draft.Date, title: draft["Entry title"], body: draft["Journal entry"], feeling: null, tags: ["Work", "next"], isDraft: false,
    } }),
  );
  expect(history).toHaveTextContent(entry.title!);
});

it("renders the redesigned desktop header, prompt card and tool rail", async () => {
  render(
    <WorkspaceProvider userId={entry.userId}>
      <QueryClientProvider client={client}><JournalPage /></QueryClientProvider>
    </WorkspaceProvider>,
  );
  expect(await screen.findByText("Your private space")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Journal" })).toBeInTheDocument();
  expect(screen.getByText("A prompt for today")).toBeInTheDocument();
  expect(screen.getByText("Journal tools")).toBeInTheDocument();
  expect(screen.getByText("Your words stay yours.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Browse entries" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "New entry" })).toBeInTheDocument();
  const body = field("Journal entry") as HTMLTextAreaElement;
  expect(body.value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Use this prompt" }));
  expect(body.value).toContain("> ");
});

it("protects title-only drafts on New entry and saved-entry edits on Close until explicit discard", async () => {
  const history = await showJournal();
  fireEvent.click(history);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fill("Entry title", "No body yet");
  fireEvent.click(screen.getByRole("button", { name: "New entry" }));
  const prompt = () => within(screen.getByRole("dialog", { name: "Unsaved journal changes" }));
  expect(prompt().getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.click(prompt().getByRole("button", { name: "Discard" }));
  expect(field("Entry title")).toHaveValue("");

  openSavedEntryFromBrowse();
  fill("Tags (comma separated)", "private edit");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(prompt().getByRole("button", { name: "Keep editing" }));
  expect(field("Tags (comma separated)")).toHaveValue("private edit");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(prompt().getByRole("button", { name: "Discard" }));
  expect(field("Tags (comma separated)")).toHaveValue("");
  expect(writes).toEqual([]);
});

/* -------------------------------------------------------------------------- */
/*                      Server draft autosave (Slice A)                       */
/* -------------------------------------------------------------------------- */

const PUBLISHED_ENTRY: JournalEntry = {
  ...entry,
  id: "published-one",
  title: "Already published",
  body: "Published writing",
  isDraft: false,
  version: 3,
};

const DRAFT_ENTRY: JournalEntry = {
  ...entry,
  id: "draft-one",
  title: "Draft in progress",
  body: "Draft writing",
  isDraft: true,
  version: 1,
};

const AUTOSAVE_WAIT = { timeout: 4000 };

function draftWrites() {
  return writes.filter((write) => write.payload.isDraft === true);
}

it("new entry: typing autosaves a draft (POST isDraft) then PATCHes the same draft on the next edit", async () => {
  await showJournalNoOpen();
  await openNewComposer();

  fill("Journal entry", "Autosaved draft body");
  // Debounce window shows Saving… while the request is pending/armed.
  expect(composerStatus()).toHaveTextContent("Saving…");
  await waitFor(
    () => expect(composerStatus()).toHaveTextContent("Draft saved"),
    AUTOSAVE_WAIT,
  );
  expect(screen.getByText("Draft — not published")).toBeInTheDocument();

  const first = draftWrites();
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({
    path: "/api/workspace/journal",
    payload: { isDraft: true, body: "Autosaved draft body" },
  });
  expect(first[0]!.payload.baseUpdatedAt).toBeUndefined();

  // Second edit PATCHes the returned draft id — no second create, no publish.
  fill("Journal entry", "Second edit of the draft");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);
  const all = draftWrites();
  expect(all).toHaveLength(2);
  expect(all[1]).toMatchObject({
    path: "/api/workspace/journal/new",
    payload: {
      isDraft: true,
      body: "Second edit of the draft",
      baseUpdatedAt: entry.updatedAt,
    },
  });
  expect(writes.filter((write) => write.payload.isDraft !== true)).toEqual([]);
  expect(field("Journal entry")).toHaveValue("Second edit of the draft");
});

it("server failure keeps the text, reports Not saved + local-only, then recovers on the next edit", async () => {
  failWrite = true;
  await showJournalNoOpen();
  await openNewComposer();

  fill("Journal entry", "Text survives a failed autosave");
  await waitFor(
    () =>
      expect(composerStatus()).toHaveTextContent("Not saved · Kept on this device only"),
    AUTOSAVE_WAIT,
  );
  expect(field("Journal entry")).toHaveValue("Text survives a failed autosave");
  // localStorage draft mirror was written.
  await waitFor(() =>
    expect(
      Object.keys(window.localStorage).some((key) => key.startsWith("ethos-journal-draft:")),
    ).toBe(true),
  );
  // No tight retry loop: nothing more is sent while the user does not type.
  const afterFailure = writes.length;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(writes.length).toBe(afterFailure);

  failWrite = false;
  fill("Journal entry", "Text survives a failed autosave, edited again");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);
});

it("a version conflict (409) halts autosave and never overwrites the server copy", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "First draft body");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  conflictWrite = true;
  fill("Journal entry", "Conflicting draft body");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Not saved"), AUTOSAVE_WAIT);

  conflictWrite = false;
  const afterConflict = writes.length;
  // Autosave is halted: further typing must not send anything.
  fill("Journal entry", "Conflicting draft body, typed again");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(writes.length).toBe(afterConflict);
});

it("draft autosave sends baseUpdatedAt and halts on a multi-device 409 while keeping the local draft", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "Device A initial text");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  conflictWrite = true;
  fill("Journal entry", "Device A follow-up");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Not saved"), AUTOSAVE_WAIT);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({
    path: "/api/workspace/journal/new",
    payload: {
      isDraft: true,
      body: "Device A follow-up",
      version: 1,
      baseUpdatedAt: entry.updatedAt,
    },
  });
  // User text is preserved in the editor and in the local draft record.
  expect(field("Journal entry")).toHaveValue("Device A follow-up");
  await waitFor(() => {
    const raw = window.localStorage.getItem(draftRecordKey(null));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!).state.body).toBe("Device A follow-up");
  });
  // Autosave is halted: further edits do not overwrite the server copy.
  const afterConflict = writes.length;
  fill("Journal entry", "Device A follow-up again");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(writes.length).toBe(afterConflict);
});

it("published entries get ZERO draft autosave calls, and explicit submit still works", async () => {
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      return Response.json({ entry: { ...PUBLISHED_ENTRY, ...payload, version: 4 } });
    }
    return Response.json({ entries: [PUBLISHED_ENTRY] });
  }));
  render(
    <WorkspaceProvider userId={PUBLISHED_ENTRY.userId}>
      <QueryClientProvider client={client}><JournalPage /></QueryClientProvider>
    </WorkspaceProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  fireEvent.click((await screen.findByText("Already published")).closest("button")!);

  fill("Journal entry", "Edited published body");
  await waitFor(
    () => expect(composerStatus()).toHaveTextContent("Saved on this device only — not published"),
    { timeout: 2000 },
  );
  await new Promise((resolve) => setTimeout(resolve, 1500));
  // Boundary lock-in: typing alone never triggers a server mutation.
  expect(writes).toEqual([]);
  expect(screen.queryByText("Draft — not published")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    path: `/api/workspace/journal/${PUBLISHED_ENTRY.id}`,
    payload: { body: "Edited published body", version: 3 },
  });
  expect(writes[0]!.payload.isDraft).toBeUndefined();
});

it("an existing server draft autosaves with PATCH isDraft and publishes with isDraft false", async () => {
  let summaryFetches = 0;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path.includes("/journal/summary")) summaryFetches += 1;
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      const version = typeof payload.version === "number" ? payload.version + 1 : 2;
      return Response.json({ entry: { ...DRAFT_ENTRY, ...payload, version } });
    }
    return Response.json({ entries: [DRAFT_ENTRY] });
  }));
  render(
    <WorkspaceProvider userId={DRAFT_ENTRY.userId}>
      <QueryClientProvider client={client}><JournalPage /></QueryClientProvider>
    </WorkspaceProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  fireEvent.click((await screen.findByText("Draft in progress")).closest("button")!);
  expect(screen.getByText("Draft — not published")).toBeInTheDocument();

  // Opening a draft must not autosave by itself.
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(writes).toEqual([]);

  fill("Journal entry", "Existing draft, edited");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);
  expect(draftWrites()).toHaveLength(1);
  expect(draftWrites()[0]).toMatchObject({
    path: `/api/workspace/journal/${DRAFT_ENTRY.id}`,
    payload: {
      isDraft: true,
      body: "Existing draft, edited",
      version: 1,
      baseUpdatedAt: DRAFT_ENTRY.updatedAt,
    },
  });

  // Explicit publish remains available for a valid autosaved draft.
  const publish = screen.getByRole("button", { name: "Publish entry" });
  expect(publish).toBeEnabled();
  const summaryFetchesBeforePublish = summaryFetches;
  fireEvent.click(publish);
  await waitFor(() => expect(writes.filter((w) => w.payload.isDraft === false)).toHaveLength(1));
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Saved"));
  // Publishing invalidates the whole journal query root (summary included).
  await waitFor(() => expect(summaryFetches).toBeGreaterThan(summaryFetchesBeforePublish));
});

/* -------------------------------------------------------------------------- */
/*              Reliable autosave, restore and server-changed               */
/* -------------------------------------------------------------------------- */

function draftRecordKey(entryId: string | null) {
  return `ethos-journal-draft:${entry.userId}:${entryId ?? "new"}`;
}

function baseComposerState(overrides: Record<string, unknown> = {}) {
  return {
    entryDate: entry.entryDate,
    title: "",
    body: "",
    feelings: [],
    feelingIntensity: null,
    energy: null,
    influences: [],
    tags: "",
    linkedGoalId: "",
    linkedHabitId: "",
    isOneLine: false,
    unlockAt: "",
    ...overrides,
  };
}

function seedLocalDraft(
  entryId: string | null,
  body: string,
  meta: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
) {
  window.localStorage.setItem(
    draftRecordKey(entryId),
    JSON.stringify({
      state: { ...baseComposerState({ body, ...overrides }), markJournalDone: false },
      markJournalDone: false,
      meta,
    }),
  );
}

function renderJournal() {
  return render(
    <WorkspaceProvider userId={entry.userId}>
      <QueryClientProvider client={client}><JournalPage /></QueryClientProvider>
    </WorkspaceProvider>,
  );
}

it("unmount flushes pending new-entry edits before the 500ms mirror and restores them on remount", async () => {
  const first = renderJournal();
  await screen.findByRole("heading", { name: "Journal" });
  await openNewComposer();
  fill("Journal entry", "Typed just before auto-lock");
  expect(window.localStorage.getItem(draftRecordKey(null))).toBeNull();
  first.unmount();
  const raw = window.localStorage.getItem(draftRecordKey(null));
  expect(raw).toBeTruthy();
  expect(JSON.parse(raw!).state.body).toBe("Typed just before auto-lock");

  renderJournal();
  await openNewComposer();
  expect(await screen.findByText("Draft restored from this device.")).toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("Typed just before auto-lock");
  expect(composerStatus()).toHaveTextContent("Not saved · Kept on this device only");
});

it("restores unpublished published-entry edits and discards them only after confirmation", async () => {
  const first = renderJournal();
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  fireEvent.click((await screen.findByText("A saved entry")).closest("button")!);
  fill("Journal entry", "Unpublished local edit");
  first.unmount();
  const raw = window.localStorage.getItem(draftRecordKey(entry.id));
  expect(raw).toBeTruthy();
  const stored = JSON.parse(raw!);
  expect(stored.state.body).toBe("Unpublished local edit");
  expect(stored.meta.baseUpdatedAt).toBe(entry.updatedAt);

  renderJournal();
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  fireEvent.click((await screen.findByText("A saved entry")).closest("button")!);
  expect(
    await screen.findByText("Unpublished changes restored from this device."),
  ).toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("Unpublished local edit");
  expect(composerStatus()).toHaveTextContent("Saved on this device only — not published");

  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  const dialog = () => within(screen.getByRole("dialog", { name: "Discard on-device edits?" }));
  fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
  expect(
    screen.getByText("Unpublished changes restored from this device."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  fireEvent.click(dialog().getByRole("button", { name: "Discard" }));
  expect(field("Journal entry")).toHaveValue(entry.body);
  expect(
    screen.queryByText("Unpublished changes restored from this device."),
  ).not.toBeInTheDocument();
  expect(window.localStorage.getItem(draftRecordKey(entry.id))).toBeNull();
  expect(writes).toEqual([]);
});

it("persists an in-flight autosave id after unmount and resumes the same draft without a duplicate POST", async () => {
  let resolveFirst!: (response: Response) => void;
  const firstResponse = new Promise<Response>((resolve) => {
    resolveFirst = resolve;
  });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      if (writes.length === 1) return firstResponse;
      const id = init.method === "PATCH" ? decodeURIComponent(path.split("/").pop() ?? "new") : "new";
      const version = typeof payload.version === "number" ? payload.version + 1 : 1;
      return Response.json({
        entry: {
          ...DRAFT_ENTRY,
          ...payload,
          id,
          version,
          updatedAt: "2026-12-09T10:00:00.000Z",
        },
      });
    }
    return Response.json({ entries: [] });
  }));

  const first = renderJournal();
  await screen.findByRole("heading", { name: "Journal" });
  await openNewComposer();
  fill("Journal entry", "Draft saved across lock");
  await waitFor(() => expect(writes).toHaveLength(1), AUTOSAVE_WAIT);
  first.unmount();
  const flushed = JSON.parse(window.localStorage.getItem(draftRecordKey(null))!);
  expect(flushed.state.body).toBe("Draft saved across lock");
  expect(flushed.meta.serverDraftId).toBeNull();

  // The POST settles while the composer is unmounted (auto-lock): its returned
  // id/version must land in the local record, not be lost with React state.
  resolveFirst(
    Response.json({
      entry: {
        ...DRAFT_ENTRY,
        id: "inflight-draft",
        title: null,
        body: "Draft saved across lock",
        isDraft: true,
        version: 1,
        updatedAt: "2026-12-09T10:00:00.000Z",
      },
    }),
  );
  await waitFor(() => {
    const stored = JSON.parse(window.localStorage.getItem(draftRecordKey(null))!);
    expect(stored.meta.serverDraftId).toBe("inflight-draft");
    expect(stored.meta.serverDraftVersion).toBe(1);
  });
  expect(JSON.parse(window.localStorage.getItem(draftRecordKey(null))!).state.body).toBe(
    "Draft saved across lock",
  );

  renderJournal();
  await openNewComposer();
  expect(await screen.findByText("Draft restored from this device.")).toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("Draft saved across lock");
  fill("Journal entry", "Draft saved across lock, edited after remount");
  await waitFor(() => expect(writes).toHaveLength(2), AUTOSAVE_WAIT);
  expect(writes[1]).toMatchObject({
    path: "/api/workspace/journal/inflight-draft",
    payload: {
      isDraft: true,
      body: "Draft saved across lock, edited after remount",
      version: 1,
    },
  });
  expect(writes.filter((write) => write.path === "/api/workspace/journal")).toHaveLength(1);
});

it("warns when a published entry changed on the server and keeps the stale base for the 409 dialog", async () => {
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      if (conflictWrite) {
        return Response.json(
          {
            error: { code: "VERSION_CONFLICT", message: "Journal entry changed on another device." },
            code: "VERSION_CONFLICT",
            serverEntry: { ...PUBLISHED_ENTRY, body: "Newer server text", version: 7 },
          },
          { status: 409 },
        );
      }
      return Response.json({ entry: { ...PUBLISHED_ENTRY, ...payload, version: 4 } });
    }
    return Response.json({ entries: [PUBLISHED_ENTRY] });
  }));
  seedLocalDraft(
    PUBLISHED_ENTRY.id,
    "My local published edits",
    {
      baseVersion: 1,
      baseUpdatedAt: "2026-12-01T00:00:00.000Z",
      serverDraftId: null,
      serverDraftVersion: null,
      signature: null,
    },
    { title: PUBLISHED_ENTRY.title, tags: "work" },
  );
  renderJournal();
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  fireEvent.click((await screen.findByText("Already published")).closest("button")!);
  expect(
    await screen.findByText(
      "This entry changed on the server since these on-device edits were made.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Discard my edits" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Keep my edits" }));
  expect(
    await screen.findByText("Unpublished changes restored from this device."),
  ).toBeInTheDocument();

  conflictWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    path: `/api/workspace/journal/${PUBLISHED_ENTRY.id}`,
    payload: { body: "My local published edits", version: 1 },
  });
  expect(await screen.findByText("Version conflict")).toBeInTheDocument();
});

it("warns on a draft changed on the server, halts autosave, and rebases on Use my version", async () => {
  const serverDraft: JournalEntry = {
    ...DRAFT_ENTRY,
    id: "changed-draft",
    title: "Draft in progress",
    body: "Newer server draft",
    isDraft: true,
    version: 4,
    updatedAt: "2026-12-09T08:00:00.000Z",
  };
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      const version = typeof payload.version === "number" ? payload.version + 1 : 1;
      return Response.json({ entry: { ...serverDraft, ...payload, version } });
    }
    return Response.json({ entries: [serverDraft] });
  }));
  seedLocalDraft(
    serverDraft.id,
    "My local draft edits",
    {
      baseVersion: 1,
      baseUpdatedAt: "2026-12-08T00:00:00.000Z",
      serverDraftId: serverDraft.id,
      serverDraftVersion: 1,
      signature: null,
    },
    { title: serverDraft.title, tags: "work" },
  );
  renderJournal();
  fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
  fireEvent.click((await screen.findByText("Draft in progress")).closest("button")!);
  expect(
    await screen.findByText(
      "This entry changed on the server since these on-device edits were made.",
    ),
  ).toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("My local draft edits");

  fill("Journal entry", "My local draft edits 2");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(writes).toEqual([]);

  fireEvent.click(screen.getByRole("button", { name: "Use my version" }));
  expect(composerStatus()).toHaveTextContent("Saving…");
  await waitFor(() => expect(draftWrites()).toHaveLength(1), AUTOSAVE_WAIT);
  expect(draftWrites()[0]).toMatchObject({
    path: `/api/workspace/journal/${serverDraft.id}`,
    payload: { isDraft: true, body: "My local draft edits 2", version: 4 },
  });
});

function showJournalNoOpen() {
  render(
    <WorkspaceProvider userId={entry.userId}>
      <QueryClientProvider client={client}><JournalPage /></QueryClientProvider>
    </WorkspaceProvider>,
  );
  return screen.findByRole("heading", { name: "Journal" });
}

async function openNewComposer() {
  fireEvent.click(await screen.findByRole("button", { name: "New entry" }));
}

/* -------------------------------------------------------------------------- */
/*                              Focus mode (Step 2)                           */
/* -------------------------------------------------------------------------- */

function focusToggleButton() {
  return within(screen.getByRole("form")).getByRole("button", { name: "Focus mode" });
}

it("focus mode hides journal chrome and restores it on Exit, moving focus to the editor and back", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  const body = field("Journal entry");
  expect(screen.getByRole("heading", { name: "Journal" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Grow section" })).toBeInTheDocument();
  expect(screen.getByRole("complementary", { name: "Journal sidebar" })).toBeInTheDocument();
  expect(screen.getByText("Your private space")).toBeInTheDocument();
  expect(screen.getByText("Your words stay yours.")).toBeInTheDocument();

  fireEvent.click(focusToggleButton());

  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
  expect(screen.queryByRole("heading", { name: "Journal" })).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Grow section" })).not.toBeInTheDocument();
  expect(screen.queryByRole("complementary", { name: "Journal sidebar" })).not.toBeInTheDocument();
  expect(screen.queryByText("Your private space")).not.toBeInTheDocument();
  expect(screen.queryByText("Your words stay yours.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Exit focus mode" })).toBeInTheDocument();
  expect(field("Journal entry")).toBe(body);
  expect(body).toHaveFocus();

  fireEvent.click(screen.getByRole("button", { name: "Exit focus mode" }));

  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
  expect(screen.getByRole("heading", { name: "Journal" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Grow section" })).toBeInTheDocument();
  expect(screen.getByRole("complementary", { name: "Journal sidebar" })).toBeInTheDocument();
  expect(screen.getByText("Your private space")).toBeInTheDocument();
  expect(screen.getByText("Your words stay yours.")).toBeInTheDocument();
  expect(focusToggleButton()).toHaveFocus();
  expect(field("Journal entry")).toBe(body);
});

it("Escape exits focus only when no dialog is open; an open dialog consumes the first Escape", async () => {
  seedLocalDraft(null, "Restored draft body", {
    baseVersion: null,
    baseUpdatedAt: null,
    serverDraftId: null,
    serverDraftVersion: null,
    signature: null,
  });
  renderJournal();
  expect(await screen.findByText("Draft restored from this device.")).toBeInTheDocument();

  fireEvent.click(focusToggleButton());
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
  expect(field("Journal entry")).toHaveValue("Restored draft body");

  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  const dialog = await screen.findByRole("dialog", { name: "Discard on-device edits?" });

  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  // Dialog closed first; focus mode and its hidden chrome remain active.
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
  expect(screen.queryByRole("heading", { name: "Journal" })).not.toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("Restored draft body");

  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
  expect(screen.getByRole("heading", { name: "Journal" })).toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("Restored draft body");
  expect(focusToggleButton()).toHaveFocus();
});

it("typing survives focus enter/exit without remounting the editor, keeping dirty state and live save status", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "Focus mode keeps this draft");
  expect(composerStatus()).toHaveTextContent("Saving…");
  const bodyNode = field("Journal entry");

  fireEvent.click(focusToggleButton());

  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
  expect(field("Journal entry")).toBe(bodyNode);
  expect(composerStatus()).toBeVisible();
  expect(composerStatus()).toHaveTextContent("Saving…");
  expect(screen.getByText("Draft — not published")).toBeInTheDocument();
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);
  expect(composerStatus()).toBeVisible();
  expect(field("Journal entry")).toHaveValue("Focus mode keeps this draft");

  fireEvent.click(screen.getByRole("button", { name: "Exit focus mode" }));

  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
  expect(field("Journal entry")).toBe(bodyNode);
  expect(field("Journal entry")).toHaveValue("Focus mode keeps this draft");
  expect(composerStatus()).toHaveTextContent("Draft saved");
  expect(focusToggleButton()).toHaveFocus();

  // Still dirty: requesting a new entry prompts before discarding.
  fireEvent.click(screen.getByRole("button", { name: "New entry" }));
  const prompt = within(await screen.findByRole("dialog", { name: "Unsaved journal changes" }));
  fireEvent.click(prompt.getByRole("button", { name: "Keep editing" }));
  expect(field("Journal entry")).toBe(bodyNode);
  expect(field("Journal entry")).toHaveValue("Focus mode keeps this draft");

  fireEvent.click(focusToggleButton());
  expect(field("Journal entry")).toBe(bodyNode);
  expect(field("Journal entry")).toHaveValue("Focus mode keeps this draft");
  expect(composerStatus()).toHaveTextContent("Draft saved");
});

it("unmounting Journal resets shared focus mode so global navigation cannot stay hidden", async () => {
  const view = renderJournal();
  await screen.findByRole("heading", { name: "Journal" });
  await openNewComposer();
  fireEvent.click(focusToggleButton());
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);

  view.unmount();
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
});

it("mobile composer sheet hides page chrome in focus mode, keeps Exit and status visible, and preserves the draft", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await showJournalNoOpen();
  await openNewComposer();
  const dialog = await screen.findByRole("dialog", { name: "New entry" });
  const sheet = within(dialog);

  fireEvent.click(sheet.getByRole("button", { name: "Focus mode" }));
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
  expect(screen.queryByRole("heading", { name: "Journal" })).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Journal views" })).not.toBeInTheDocument();
  expect(sheet.getByRole("button", { name: "Exit focus mode" })).toBeInTheDocument();

  fireEvent.change(sheet.getByLabelText("Journal entry"), {
    target: { value: "Mobile focus draft" },
  });
  expect(sheet.getByRole("status")).toHaveTextContent("Saving…");
  expect(sheet.getByRole("status")).toBeVisible();

  fireEvent.click(sheet.getByRole("button", { name: "Exit focus mode" }));
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
  expect(screen.getByRole("heading", { name: "Journal", hidden: true })).toBeInTheDocument();
  expect(
    screen.getByRole("navigation", { name: "Journal views", hidden: true }),
  ).toBeInTheDocument();
  expect(sheet.getByLabelText("Journal entry")).toHaveValue("Mobile focus draft");
  expect(sheet.getByRole("status")).toBeVisible();
});

it("publishing a new entry does not resurrect a local draft or overwrite it on the next New entry", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "Publish this new entry");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  fireEvent.click(screen.getByRole("button", { name: "Publish entry" }));
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Saved"), AUTOSAVE_WAIT);
  await waitFor(() => expect(window.localStorage.getItem(draftRecordKey(null))).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "New entry" }));
  expect(field("Journal entry")).toHaveValue("");
  fill("Journal entry", "Fresh entry after publish");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  const drafts = draftWrites();
  expect(drafts[drafts.length - 1]).toMatchObject({
    path: "/api/workspace/journal",
    payload: { isDraft: true, body: "Fresh entry after publish" },
  });
  expect(writes.some((write) => write.path === "/api/workspace/journal/new" && write.payload.isDraft === true)).toBe(false);
});

it("clearing a new-entry draft then typing creates a new draft instead of PATCHing the old row", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "First autosaved draft");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  fill("Journal entry", "");
  fill("Journal entry", "Fresh after clearing");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  const drafts = draftWrites();
  expect(drafts).toHaveLength(2);
  expect(drafts[1]).toMatchObject({
    path: "/api/workspace/journal",
    payload: { isDraft: true, body: "Fresh after clearing" },
  });
});

it("clicking New entry while already in a new-entry draft session starts a fresh draft after discard", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "Old draft row");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  fireEvent.click(screen.getByRole("button", { name: "New entry" }));
  const prompt = within(await screen.findByRole("dialog", { name: "Unsaved journal changes" }));
  fireEvent.click(prompt.getByRole("button", { name: "Discard" }));
  expect(field("Journal entry")).toHaveValue("");

  fill("Journal entry", "Fresh after new entry discard");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  const drafts = draftWrites();
  expect(drafts).toHaveLength(2);
  expect(drafts[1]).toMatchObject({
    path: "/api/workspace/journal",
    payload: { isDraft: true, body: "Fresh after new entry discard" },
  });
});

it("restoring a legacy local draft never PATCHes a previously associated published entry", async () => {
  seedLocalDraft(null, "Legacy local text", {
    baseVersion: 2,
    baseUpdatedAt: entry.updatedAt,
    serverDraftId: "published-one",
    serverDraftVersion: 3,
    signature: null,
  });
  await showJournalNoOpen();
  expect(await screen.findByText("Draft restored from this device.")).toBeInTheDocument();
  expect(field("Journal entry")).toHaveValue("Legacy local text");

  fill("Journal entry", "Legacy local text edited");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  const drafts = draftWrites();
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({
    path: "/api/workspace/journal",
    payload: { isDraft: true, body: "Legacy local text edited" },
  });
  expect(writes.some((write) => write.path === "/api/workspace/journal/published-one")).toBe(false);
});

it("new-entry conflict offers saving local text as a new entry without overwriting the server entry", async () => {
  await showJournalNoOpen();
  await openNewComposer();
  fill("Journal entry", "My local conflict text");
  await waitFor(() => expect(composerStatus()).toHaveTextContent("Draft saved"), AUTOSAVE_WAIT);

  conflictWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Publish entry" }));
  expect(await screen.findByText("Version conflict")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save mine as new entry" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Use server version" })).not.toBeInTheDocument();

  conflictWrite = false;
  fireEvent.click(screen.getByRole("button", { name: "Save mine as new entry" }));
  await waitFor(() =>
    expect(writes.some((write) => write.payload.isDraft === false)).toBe(true),
  );
  const published = writes.filter((write) => write.payload.isDraft === false);
  expect(published[published.length - 1]).toMatchObject({
    path: "/api/workspace/journal",
    payload: { isDraft: false, body: "My local conflict text" },
  });
  expect(published[published.length - 1]!.payload.version).toBeUndefined();
  expect(writes.some((write) => write.path === `/api/workspace/journal/${entry.id}`)).toBe(false);
});

it("mobile Escape closes the composer sheet first, keeps focus mode with an Exit control, and a second Escape exits", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await showJournalNoOpen();
  await openNewComposer();
  const dialog = await screen.findByRole("dialog", { name: "New entry" });
  const sheet = within(dialog);

  fireEvent.click(sheet.getByRole("button", { name: "Focus mode" }));
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);

  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(true);
  expect(screen.queryByRole("heading", { name: "Journal" })).not.toBeInTheDocument();
  const exitPanel = screen.getByRole("region", { name: "Focus mode" });
  expect(within(exitPanel).getByRole("button", { name: "Exit focus mode" })).toBeVisible();

  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(useWorkspaceUIStore.getState().journalFocusMode).toBe(false);
  expect(screen.getByRole("heading", { name: "Journal" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Journal views" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Focus mode" })).not.toBeInTheDocument();
});
