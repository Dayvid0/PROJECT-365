// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { JournalEntry } from "@/domain/journal";
import JournalPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/journal" }));

const entry: JournalEntry = {
  id: "one", userId: "journal-qa", title: "A saved entry", body: "Original writing",
  entryDate: "2026-12-08", feeling: null, tags: ["work"], source: "manual", sourceWeekStart: null,
  createdAt: "2026-12-08T03:00:00.000Z", updatedAt: "2026-12-08T03:00:00.000Z",
};

let client: QueryClient;
let failWrite: boolean;
let writes: Array<{ path: string; payload: Record<string, unknown> }>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  failWrite = false;
  writes = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      const payload = JSON.parse(String(init.body));
      writes.push({ path, payload });
      if (failWrite) return Response.json({ error: { message: "Try again when connected." } }, { status: 503 });
      return Response.json({ entry: { ...entry, ...payload, id: "new", tags: ["work", "next"] } });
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

it("opens a saved entry clean and tracks each field independently against the baseline", async () => {
  fireEvent.click(await showJournal());
  expect(screen.getByRole("status")).toHaveTextContent("Saved");
  const save = screen.getByRole("button", { name: "Save changes" });
  expect(save).toBeDisabled();

  for (const [label, next, previous] of [
    ["Entry title", "A new title", entry.title!], ["Journal entry", "Different writing", entry.body],
    ["Date", "2026-12-09", entry.entryDate], ["Tags (comma separated)", "work, next", "work"],
  ] as const) {
    fill(label, next);
    expect(screen.getByRole("status")).toHaveTextContent("Unsaved changes");
    expect(save).toBeEnabled();
    fill(label, previous);
    expect(save).toBeDisabled();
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
  expect(writes).toEqual([]);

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
  expect(writes).toEqual(Array(2).fill({ path: "/api/workspace/journal", payload: {
    entryDate: draft.Date, title: draft["Entry title"], body: draft["Journal entry"], feeling: null, tags: ["Work", "next"],
  } }));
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
