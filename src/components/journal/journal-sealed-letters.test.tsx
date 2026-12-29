// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JournalLetterMetadata } from "@/domain/journal";
import { JournalSealedLetters } from "./journal-sealed-letters";

const originalTz = process.env.TZ;

const USER_ID = "journal-qa";
const SEALED_LETTER: JournalLetterMetadata = {
  id: "sealed-one",
  title: "Open when older",
  entryDate: "2026-12-20",
  unlockAt: "2030-01-15T05:00:00.000Z",
  isDraft: false,
};
const DUE_LETTER: JournalLetterMetadata = {
  id: "due-one",
  title: "Ready letter",
  entryDate: "2026-12-01",
  unlockAt: "2026-12-29T05:00:00.000Z",
  isDraft: false,
};

let client: QueryClient;
let requests: Array<{ path: string; method: string; payload: Record<string, unknown> | null }>;
let rejectReschedule: boolean;

function renderSealedSurface(onOpenEntry = vi.fn()) {
  render(
    <QueryClientProvider client={client}>
      <JournalSealedLetters userId={USER_ID} onOpenEntry={onOpenEntry} />
    </QueryClientProvider>,
  );
  return onOpenEntry;
}

beforeEach(() => {
  process.env.TZ = "America/New_York";
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  requests = [];
  rejectReschedule = false;
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const payload =
        typeof init?.body === "string" ? JSON.parse(init.body) : null;
      if (method !== "GET") requests.push({ path, method, payload });
      if (path.endsWith("/journal/letters")) {
        return Response.json({
          sealed: [
            {
              ...SEALED_LETTER,
              // A hypothetical leaked field must never render or leak into UI.
              body: "SEALED_BODY_SENTINEL",
            },
          ],
          due: [
            {
              ...DUE_LETTER,
              body: "DUE_BODY_SENTINEL",
            },
          ],
        });
      }
      if (path.endsWith("/reschedule")) {
        if (rejectReschedule) {
          return Response.json(
            { error: { message: "Choose a future date for this letter." } },
            { status: 400 },
          );
        }
        return Response.json({
          letter: { ...SEALED_LETTER, unlockAt: payload?.unlockAt },
        });
      }
      if (method === "DELETE") return Response.json({ ok: true });
      return Response.json({ entries: [] });
    }),
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe("JournalSealedLetters", () => {
  it("lists sealed and due letters with metadata only and exact 00:00 local open instants", async () => {
    renderSealedSurface();

    expect(await screen.findByText("Open when older")).toBeInTheDocument();
    expect(screen.getByText("Ready letter")).toBeInTheDocument();
    expect(screen.getByText("Entry Dec 20, 2026")).toBeInTheDocument();
    expect(
      screen.getByText("Opens Jan 15, 2030 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Opens Dec 29, 2026 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();
    expect(screen.queryByText("SEALED_BODY_SENTINEL")).not.toBeInTheDocument();
    expect(screen.queryByText("DUE_BODY_SENTINEL")).not.toBeInTheDocument();
  });

  it("reschedules a sealed letter with a live 00:00 local/timezone preview", async () => {
    renderSealedSurface();
    fireEvent.click(
      await screen.findByRole("button", { name: "Reschedule Open when older" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Reschedule sealed letter",
    });
    const dateInput = within(dialog).getByLabelText("New open date");
    expect(dateInput).toHaveValue("2030-01-15");
    expect(
      within(dialog).getByText("Opens Jan 15, 2030 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();

    fireEvent.change(dateInput, { target: { value: "2030-02-20" } });
    expect(
      within(dialog).getByText("Opens Feb 20, 2030 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();

    fireEvent.change(dateInput, { target: { value: "2030-07-04" } });
    expect(
      within(dialog).getByText("Opens Jul 4, 2030 at 00:00 (America/New_York)"),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      path: "/api/workspace/journal/sealed-one/reschedule",
      method: "POST",
      payload: { unlockAt: "2030-07-04T04:00:00.000Z" },
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Reschedule sealed letter" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("surfaces validation errors for a rejected past date and keeps the dialog open", async () => {
    rejectReschedule = true;
    renderSealedSurface();
    fireEvent.click(
      await screen.findByRole("button", { name: "Reschedule Open when older" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Reschedule sealed letter",
    });
    fireEvent.change(within(dialog).getByLabelText("New open date"), {
      target: { value: "2020-01-01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await within(dialog).findByText("Choose a future date for this letter."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Reschedule sealed letter" }),
    ).toBeInTheDocument();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.payload).toEqual({ unlockAt: "2020-01-01T05:00:00.000Z" });
  });

  it("requires delete confirmation and only sends DELETE after confirming", async () => {
    renderSealedSurface();
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete Open when older" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Delete sealed letter?",
    });
    expect(
      within(dialog).getByText(/cannot be read before it opens/i),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(requests).toEqual([]);

    fireEvent.click(
      screen.getByRole("button", { name: "Delete Open when older" }),
    );
    const confirmDialog = await screen.findByRole("dialog", {
      name: "Delete sealed letter?",
    });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      path: "/api/workspace/journal/sealed-one",
      method: "DELETE",
      payload: null,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Delete sealed letter?" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("opens a due letter and persists per-letter dismissal so it stays hidden", async () => {
    const onOpenEntry = renderSealedSurface();
    fireEvent.click(
      await screen.findByRole("button", { name: "Open Ready letter" }),
    );
    expect(onOpenEntry).toHaveBeenCalledWith("due-one");

    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss notice for Ready letter" }),
    );
    expect(screen.queryByText("Ready letter")).not.toBeInTheDocument();
    expect(
      window.localStorage.getItem(
        `ethos-journal-due-dismissed:${USER_ID}:due-one:${DUE_LETTER.unlockAt}`,
      ),
    ).toBe("1");
    // Sealed letters are unaffected.
    expect(screen.getByText("Open when older")).toBeInTheDocument();
  });
});
