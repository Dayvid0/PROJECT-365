// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { JournalEntry } from "@/domain/journal";
import { JournalExportDialog } from "./journal-panels";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/journal" }));

const entries: JournalEntry[] = [
  {
    id: "published",
    userId: "export-ui",
    entryDate: "2026-12-01",
    title: "Published entry",
    body: "Published body",
    feeling: null,
    tags: [],
    source: "manual",
    sourceWeekStart: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    isDraft: false,
  },
  {
    id: "draft",
    userId: "export-ui",
    entryDate: "2026-12-02",
    title: "Draft entry",
    body: "Draft body",
    feeling: null,
    tags: [],
    source: "manual",
    sourceWeekStart: null,
    createdAt: "2026-12-02T08:00:00.000Z",
    updatedAt: "2026-12-02T08:00:00.000Z",
    isDraft: true,
  },
  {
    id: "sealed",
    userId: "export-ui",
    entryDate: "2026-12-03",
    title: "Sealed entry",
    body: "SEALED_SENTINEL_UI_DO_NOT_EXPORT",
    bodyPlain: "SEALED_SENTINEL_UI_DO_NOT_EXPORT",
    preview: "SEALED_SENTINEL_UI_DO_NOT_EXPORT",
    feeling: null,
    tags: [],
    source: "manual",
    sourceWeekStart: null,
    createdAt: "2026-12-03T08:00:00.000Z",
    updatedAt: "2026-12-03T08:00:00.000Z",
    isLocked: true,
    unlockAt: "2030-01-15T12:00:00.000Z",
  },
];

let client: QueryClient;
let downloads: Array<{ download: string; blob: Blob }>;
let createObjectURL: ReturnType<typeof vi.fn>;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  downloads = [];
  createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:export-${downloads.length}`;
    downloads.push({ download: "", blob });
    return url;
  });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const pending = downloads[downloads.length - 1];
    if (pending) pending.download = this.download;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ entries })),
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

function renderDialog() {
  return render(
    <QueryClientProvider client={client}>
      <JournalExportDialog userId="export-ui" open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}

async function readyButtons() {
  const markdown = screen.getByRole("button", { name: "Markdown" });
  await waitFor(() => expect(markdown).toBeEnabled());
  return {
    markdown,
    json: screen.getByRole("button", { name: "JSON" }),
    zip: screen.getByRole("button", { name: "Download ZIP" }),
    print: screen.getByRole("button", { name: "Print / PDF" }),
  };
}

it("keeps Markdown, JSON, and Print actions working and adds ZIP download", async () => {
  const fakeWindow = {
    document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
    focus: vi.fn(),
    print: vi.fn(),
  };
  const openSpy = vi
    .spyOn(window, "open")
    .mockReturnValue(fakeWindow as unknown as Window);
  renderDialog();
  const buttons = await readyButtons();

  fireEvent.click(buttons.markdown);
  expect(downloads[0]?.download).toMatch(/^ethos-journal-all-to-.*\.md$/);
  expect(downloads[0]?.blob.type).toBe("text/markdown;charset=utf-8");

  fireEvent.click(buttons.json);
  expect(downloads[1]?.download).toMatch(/^ethos-journal-all-to-.*\.json$/);
  expect(downloads[1]?.blob.type).toBe("application/json;charset=utf-8");

  fireEvent.click(buttons.zip);
  await waitFor(() => expect(downloads).toHaveLength(3));
  expect(downloads[2]?.download).toMatch(/^ethos-journal-all-to-.*\.zip$/);
  expect(downloads[2]?.blob.type).toBe("application/zip");
  const zipBytes = new Uint8Array(await downloads[2]!.blob.arrayBuffer());
  expect(zipBytes.length).toBeGreaterThan(0);

  fireEvent.click(buttons.print);
  expect(openSpy).toHaveBeenCalledWith("", "_blank");
  expect(fakeWindow.print).toHaveBeenCalled();
  const printedHtml = String(fakeWindow.document.write.mock.calls[0]?.[0] ?? "");
  expect(printedHtml).toContain("Status: Draft");
  expect(printedHtml).toContain("Sealed entry");
  expect(printedHtml).not.toContain("SEALED_SENTINEL_UI_DO_NOT_EXPORT");
});

it("shows an error instead of a silent download when ZIP creation fails", async () => {
  renderDialog();
  const buttons = await readyButtons();
  createObjectURL.mockImplementationOnce(() => {
    throw new Error("ZIP archive unavailable");
  });
  fireEvent.click(buttons.zip);
  expect(await screen.findByRole("alert")).toHaveTextContent("ZIP archive unavailable");
  expect(downloads).toHaveLength(0);
});
