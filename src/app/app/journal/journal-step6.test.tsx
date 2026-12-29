// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JournalComposer } from "@/components/journal/journal-composer";
import { JournalEntryViewer } from "@/components/journal/journal-panels";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { JournalEntry, JournalLetterMetadata } from "@/domain/journal";
import { useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import JournalPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/journal" }));

const originalTz = process.env.TZ;
const USER_ID = "journal-qa";

const sealedEntry: JournalEntry = {
  id: "sealed-one",
  userId: USER_ID,
  title: "Sealed future",
  body: "",
  bodyPlain: "",
  preview: "",
  entryDate: "2026-12-20",
  feeling: null,
  tags: [],
  source: "manual",
  sourceWeekStart: null,
  createdAt: "2026-12-20T03:00:00.000Z",
  updatedAt: "2026-12-20T03:00:00.000Z",
  version: 1,
  isDraft: false,
  isLocked: true,
  unlockAt: "2030-01-15T05:00:00.000Z",
};

const sealedLetterMetadata: JournalLetterMetadata = {
  id: sealedEntry.id,
  title: sealedEntry.title,
  entryDate: sealedEntry.entryDate,
  unlockAt: sealedEntry.unlockAt!,
  isDraft: false,
};

const draftRow: JournalEntry = {
  ...sealedEntry,
  id: "draft-new",
  title: null,
  body: "",
  bodyPlain: "",
  preview: "",
  entryDate: "2026-12-29",
  isDraft: true,
  isLocked: false,
  unlockAt: null,
};

let client: QueryClient;
let requests: Array<{
  path: string;
  method: string;
  payload: Record<string, unknown> | null;
}>;
let failPublish: boolean;
let lettersResponse: { sealed: JournalLetterMetadata[]; due: JournalLetterMetadata[] };
let sealedEntryResponse: JournalEntry;
let sealedVersionBody: string;

function jsonRequest(path: string, init?: RequestInit) {
  return {
    path,
    method: init?.method ?? "GET",
    payload:
      typeof init?.body === "string"
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : null,
  };
}

function installDefaultFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const request = jsonRequest(path, init);
      if (method !== "GET") requests.push(request);

      if (path.endsWith("/journal/letters")) {
        return Response.json(lettersResponse);
      }
      if (path.includes("/journal/sealed-one?details=1")) {
        return Response.json({
          entry: sealedEntryResponse,
          versions: [
            {
              id: "version-1",
              entryId: sealedEntryResponse.id,
              userId: USER_ID,
              version: 1,
              title: sealedEntryResponse.title,
              body: sealedVersionBody,
              savedAt: "2026-12-20T03:00:00.000Z",
            },
          ],
          attachments: [],
        });
      }
      if (method === "DELETE") return Response.json({ ok: true });
      if (method === "POST" || method === "PATCH") {
        const payload = request.payload ?? {};
        if (payload.isDraft === true) {
          return Response.json({
            entry: {
              ...draftRow,
              ...payload,
              id: "draft-new",
              isDraft: true,
              version: 1,
              updatedAt: "2026-12-29T03:00:00.000Z",
            },
          });
        }
        if (failPublish) {
          return Response.json(
            { error: { message: "Try again when connected." } },
            { status: 503 },
          );
        }
        return Response.json({
          entry: {
            ...sealedEntry,
            ...payload,
            id: "draft-new",
            body: "",
            bodyPlain: "",
            preview: "",
            isLocked: true,
            isDraft: false,
            version: 2,
            updatedAt: "2026-12-29T03:00:00.000Z",
          },
        });
      }
      return Response.json({ entries: [sealedEntryResponse] });
    }),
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

function renderComposer(entry?: JournalEntry) {
  return render(
    <WorkspaceProvider userId={USER_ID}>
      <QueryClientProvider client={client}>
        <JournalComposer userId={USER_ID} entry={entry ?? null} variant="card" />
      </QueryClientProvider>
    </WorkspaceProvider>,
  );
}

function field(name: string) {
  return screen.getByLabelText(name, { exact: true });
}

function composerStatus() {
  return within(screen.getByRole("form")).getByRole("status");
}

function draftKey(entryId: string | null) {
  return `ethos-journal-draft:${USER_ID}:${entryId ?? "new"}`;
}

beforeEach(() => {
  process.env.TZ = "America/New_York";
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  requests = [];
  failPublish = false;
  lettersResponse = { sealed: [], due: [] };
  sealedEntryResponse = sealedEntry;
  sealedVersionBody = "";
  window.localStorage.clear();
  useWorkspaceUIStore.setState({ journalFocusMode: false });
  installDefaultFetch();
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe("future letters surface placement", () => {
  it("renders the shared sealed-letter surface in desktop Journal tools", async () => {
    lettersResponse = { sealed: [sealedLetterMetadata], due: [] };
    renderPage();
    const sidebar = await screen.findByRole("complementary", {
      name: "Journal sidebar",
    });
    expect(await within(sidebar).findByText("Sealed letters")).toBeInTheDocument();
    expect(within(sidebar).getByText("Sealed future")).toBeInTheDocument();
    expect(
      within(sidebar).getByText(
        "Opens Jan 15, 2030 at 00:00 (America/New_York)",
      ),
    ).toBeInTheDocument();
  });

  it("renders the shared sealed-letter surface in mobile Insights", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    lettersResponse = { sealed: [sealedLetterMetadata], due: [] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "insights" }));
    expect(await screen.findByText("Sealed letters")).toBeInTheDocument();
    expect(screen.getByText("Sealed future")).toBeInTheDocument();
    expect(
      screen.getByText("Opens Jan 15, 2030 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();
  });
});

describe("locked letters never open an editable composer", () => {
  it("routes a sealed entry from Browse to the metadata-only viewer, hides Edit, purges stale drafts, and keeps confirmed delete", async () => {
    window.localStorage.setItem(
      draftKey(sealedEntry.id),
      JSON.stringify({ state: { body: "STALE_SEALED_SENTINEL" } }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
    const browseDialog = await screen.findByRole("dialog", { name: "Browse entries" });
    fireEvent.click(within(browseDialog).getByText("Sealed future").closest("button")!);

    const viewer = await screen.findByRole("dialog", { name: "Sealed future" });
    expect(await within(viewer).findByText(/This letter is sealed until/)).toHaveTextContent(
      "This letter is sealed until Jan 15, 2030 at 00:00 (America/New_York).",
    );
    expect(within(viewer).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(within(viewer).queryByText("STALE_SEALED_SENTINEL")).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Edit journal entry" })).not.toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(draftKey(sealedEntry.id))).toBeNull());

    // History stays bodyless while sealed.
    fireEvent.click(within(viewer).getByRole("button", { name: "Version history" }));
    expect(
      await within(viewer).findByText(
        "Version body is hidden while this letter is locked.",
      ),
    ).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: /Restore/ })).toBeDisabled();

    // Confirmed delete remains available on a locked letter.
    fireEvent.click(within(viewer).getByRole("button", { name: "Delete" }));
    const deleteDialog = await screen.findByRole("dialog", {
      name: "Move entry to Trash?",
    });
    const deleteButton = within(deleteDialog).getByRole("button", {
      name: "Delete",
    });
    expect(deleteButton).toBeDisabled();
    fireEvent.click(
      within(deleteDialog).getByLabelText(
        "I understand this locked letter will be moved to Trash",
      ),
    );
    expect(deleteButton).toBeEnabled();
    fireEvent.click(deleteButton);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      path: "/api/workspace/journal/sealed-one",
      method: "DELETE",
      payload: null,
    });
  });

  it("hides a raw locked body in the browse list", async () => {
    const sentinel = "SEALED_SENTINEL_9f3";
    sealedEntryResponse = {
      ...sealedEntry,
      body: sentinel,
      bodyPlain: sentinel,
      preview: sentinel,
    };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Browse entries" }));
    const browseDialog = await screen.findByRole("dialog", { name: "Browse entries" });
    expect(await within(browseDialog).findByText("Sealed future")).toBeInTheDocument();
    expect(within(browseDialog).queryByText(sentinel)).not.toBeInTheDocument();
  });

  it("purges a stale draft when the viewer opens a sealed entry directly", async () => {
    window.localStorage.setItem(
      draftKey(sealedEntry.id),
      JSON.stringify({ state: { body: "STALE_VIEWER_SENTINEL" } }),
    );
    render(
      <WorkspaceProvider userId={USER_ID}>
        <QueryClientProvider client={client}>
          <JournalEntryViewer
            userId={USER_ID}
            entryId={sealedEntry.id}
            open
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>
      </WorkspaceProvider>,
    );
    const viewer = await screen.findByRole("dialog", { name: "Sealed future" });
    expect(
      await within(viewer).findByText(/This letter is sealed until/),
    ).toBeInTheDocument();
    expect(within(viewer).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(draftKey(sealedEntry.id))).toBeNull());
    expect(screen.queryByText("STALE_VIEWER_SENTINEL")).not.toBeInTheDocument();
  });

  it("blocks the composer for a sealed entry, purges its draft and never restores its body", async () => {
    window.localStorage.setItem(
      draftKey(sealedEntry.id),
      JSON.stringify({ state: { body: "STALE_RESTORE_SENTINEL", unlockAt: "2030-01-15" } }),
    );
    renderComposer(sealedEntry);
    expect(
      await screen.findByText(
        "This letter is sealed until Jan 15, 2030 at 00:00 (America/New_York).",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Journal entry")).not.toBeInTheDocument();
    expect(screen.queryByText("STALE_RESTORE_SENTINEL")).not.toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(draftKey(sealedEntry.id))).toBeNull());
  });

  it("never renders a sealed sentinel or fires autosave even when a raw locked record arrives", async () => {
    const sentinel = "SEALED_SENTINEL_9f3";
    sealedEntryResponse = {
      ...sealedEntry,
      body: sentinel,
      bodyPlain: sentinel,
      preview: sentinel,
      wordCount: 12,
    };
    sealedVersionBody = sentinel;
    window.localStorage.setItem(
      draftKey(sealedEntry.id),
      JSON.stringify({ state: { body: sentinel } }),
    );

    renderComposer(sealedEntryResponse);
    expect(await screen.findByText(/This letter is sealed until/)).toBeInTheDocument();
    expect(screen.queryByText(sentinel)).not.toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(draftKey(sealedEntry.id))).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(requests).toHaveLength(0);

    render(
      <WorkspaceProvider userId={USER_ID}>
        <QueryClientProvider client={client}>
          <JournalEntryViewer
            userId={USER_ID}
            entryId={sealedEntry.id}
            open
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>
      </WorkspaceProvider>,
    );
    const viewer = await screen.findByRole("dialog", { name: sealedEntry.title! });
    expect(
      await within(viewer).findByText(/This letter is sealed until/),
    ).toBeInTheDocument();
    expect(screen.queryByText(sentinel)).not.toBeInTheDocument();
    expect(within(viewer).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole("button", { name: "Version history" }));
    expect(
      await within(viewer).findByText(
        "Version body is hidden while this letter is locked.",
      ),
    ).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: /Restore/ })).toBeDisabled();
    expect(screen.queryByText(sentinel)).not.toBeInTheDocument();
  });
});

describe("future-letter composer sealing", () => {
  async function chooseOpenDate(value: string) {
    fireEvent.click(screen.getByText("Entry settings"));
    fireEvent.click(screen.getByRole("switch", { name: "Lock until a date" }));
    const input = screen.getByLabelText("Unlock date");
    fireEvent.change(input, { target: { value } });
  }

  it("previews the live 00:00 local open instant with timezone and clears local drafts after sealing succeeds", async () => {
    renderComposer();
    await chooseOpenDate("2030-01-15");
    expect(
      screen.getByText(
        "Sealed letter — opens Jan 15, 2030 at 00:00 (America/New_York)",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Opens Jan 15, 2030 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Unlock date"), {
      target: { value: "2030-02-20" },
    });
    expect(
      screen.getByText(
        "Sealed letter — opens Feb 20, 2030 at 00:00 (America/New_York)",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Sealed letter — opens Jan 15, 2030 at 00:00 (America/New_York)",
      ),
    ).not.toBeInTheDocument();

    fireEvent.change(field("Journal entry"), {
      target: { value: "Sealed body sentinel" },
    });
    await waitFor(
      () => expect(composerStatus()).toHaveTextContent("Draft saved"),
      { timeout: 4000 },
    );

    // Draft autosave must not seal the row prematurely.
    const draftWrite = requests.find((request) => request.payload?.isDraft === true);
    expect(draftWrite).toMatchObject({
      path: "/api/workspace/journal",
      method: "POST",
      payload: {
        isDraft: true,
        body: "Sealed body sentinel",
        unlockAt: null,
      },
    });
    await waitFor(() => expect(window.localStorage.getItem(draftKey(null))).toBeTruthy());
    // Seed an entry-specific stale draft record too.
    window.localStorage.setItem(draftKey("draft-new"), "stale-entry-draft");

    fireEvent.click(screen.getByRole("button", { name: "Publish entry" }));
    await waitFor(() =>
      expect(requests.some((request) => request.payload?.isDraft === false)).toBe(true),
    );
    const publishWrite = requests.find((request) => request.payload?.isDraft === false);
    expect(publishWrite).toMatchObject({
      path: "/api/workspace/journal/draft-new",
      method: "PATCH",
      payload: {
        isDraft: false,
        unlockAt: "2030-02-20T05:00:00.000Z",
      },
    });
    await waitFor(() => expect(window.localStorage.getItem(draftKey(null))).toBeNull());
    await waitFor(() =>
      expect(window.localStorage.getItem(draftKey("draft-new"))).toBeNull(),
    );
  });

  it("keeps the local draft and reports Not saved / local-only when sealing fails", async () => {
    renderComposer();
    await chooseOpenDate("2030-01-15");
    fireEvent.change(field("Journal entry"), {
      target: { value: "Draft survives failed sealing" },
    });
    await waitFor(
      () => expect(composerStatus()).toHaveTextContent("Draft saved"),
      { timeout: 4000 },
    );
    await waitFor(() => expect(window.localStorage.getItem(draftKey(null))).toBeTruthy());

    failPublish = true;
    fireEvent.click(screen.getByRole("button", { name: "Publish entry" }));
    await waitFor(
      () =>
        expect(composerStatus()).toHaveTextContent(
          "Not saved · Kept on this device only",
        ),
      { timeout: 4000 },
    );

    const raw = window.localStorage.getItem(draftKey(null));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!).state.body).toBe("Draft survives failed sealing");
    const publishWrite = requests.find((request) => request.payload?.isDraft === false);
    expect(publishWrite).toMatchObject({
      payload: { isDraft: false, unlockAt: "2030-01-15T05:00:00.000Z" },
    });
  });
});
