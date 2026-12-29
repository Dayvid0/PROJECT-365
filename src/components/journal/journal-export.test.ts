import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import type { JournalEntry } from "@/domain/journal";
import {
  buildEntryJson,
  buildEntryMarkdown,
  buildEntryText,
  buildRangeJson,
  buildRangeMarkdown,
  buildRangePrintHtml,
  buildRangeZipBytes,
  entryTextFilename,
  formatUnlockDate,
  slugifyExportTitle,
} from "./journal-export";

const SEALED_SENTINEL = "SEALED_SENTINEL_DO_NOT_EXPORT_7f3a";
const SEALED_UNLOCK_AT = "2030-01-15T12:00:00.000Z";

function makeEntry(overrides: Partial<JournalEntry> & { id: string }): JournalEntry {
  return {
    userId: "export-test-user",
    entryDate: "2026-12-01",
    title: "Morning Pages",
    body: "Published body text",
    feeling: null,
    tags: ["journal"],
    source: "manual",
    sourceWeekStart: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}

const published = makeEntry({ id: "published", entryDate: "2026-12-01" });
const draft = makeEntry({
  id: "draft",
  entryDate: "2026-12-02",
  title: "Draft Idea",
  body: "Draft body text",
  isDraft: true,
});
const sealed = makeEntry({
  id: "sealed",
  entryDate: "2026-12-03",
  title: "Sealed Letter",
  body: SEALED_SENTINEL,
  bodyPlain: SEALED_SENTINEL,
  preview: SEALED_SENTINEL,
  tags: [],
  isLocked: true,
  unlockAt: SEALED_UNLOCK_AT,
});
// A sealed draft is constructible through the API (isDraft + future unlockAt).
// It is treated as sealed everywhere, never as a labelled draft with a body.
const sealedDraft = makeEntry({
  id: "sealed-draft",
  entryDate: "2026-12-04",
  title: "Sealed Draft Letter",
  body: SEALED_SENTINEL,
  bodyPlain: SEALED_SENTINEL,
  preview: SEALED_SENTINEL,
  tags: [],
  isDraft: true,
  isLocked: false,
  unlockAt: SEALED_UNLOCK_AT,
});

function zipFileNames(zip: JSZip): string[] {
  return Object.keys(zip.files).filter((name) => !zip.files[name]!.dir);
}

describe("single-entry export builders", () => {
  it("builds plain text with date, title, status, and body", () => {
    const publishedText = buildEntryText(published);
    expect(publishedText).toContain("2026-12-01 — Morning Pages");
    expect(publishedText).toContain("Status: Published");
    expect(publishedText).not.toContain("Status: Draft");
    expect(publishedText).toContain("Published body text");

    const draftText = buildEntryText(draft);
    expect(draftText).toContain("2026-12-02 — Draft Idea");
    expect(draftText).toContain("Status: Draft");
    expect(draftText).toContain("Draft body text");

    expect(entryTextFilename(published)).toBe(
      "ethos-journal-2026-12-01-morning-pages.txt",
    );
    expect(entryTextFilename(draft)).toBe(
      "ethos-journal-2026-12-02-draft-idea__draft.txt",
    );
  });

  it("labels markdown/JSON status and never leaks a sealed body", () => {
    const draftMarkdown = buildEntryMarkdown(draft);
    expect(draftMarkdown).toContain("Status: Draft");
    expect(buildEntryMarkdown(published)).toContain("Status: Published");

    const draftJson = JSON.parse(buildEntryJson(draft)) as Record<string, unknown>;
    expect(draftJson.status).toBe("draft");
    expect(draftJson.body).toBe("Draft body text");

    const sealedMarkdown = buildEntryMarkdown(sealed);
    expect(sealedMarkdown).toContain("Locked letter — body hidden until");
    expect(sealedMarkdown).toContain(formatUnlockDate(SEALED_UNLOCK_AT));
    expect(sealedMarkdown).not.toContain(SEALED_SENTINEL);

    const sealedText = buildEntryText(sealed);
    expect(sealedText).toContain("Locked letter — body hidden until");
    expect(sealedText).not.toContain(SEALED_SENTINEL);

    const sealedJsonRaw = buildEntryJson(sealed);
    expect(sealedJsonRaw).not.toContain(SEALED_SENTINEL);
    const sealedJson = JSON.parse(sealedJsonRaw) as Record<string, unknown>;
    expect(sealedJson.locked).toBe(true);
    expect(sealedJson.body).toBeNull();

    // Single-entry builders hide a sealed draft's body as well, even when only
    // its future unlockAt marks it sealed.
    const sealedDraftMarkdown = buildEntryMarkdown(sealedDraft);
    expect(sealedDraftMarkdown).toContain("Locked letter — body hidden until");
    expect(sealedDraftMarkdown).not.toContain(SEALED_SENTINEL);
    const sealedDraftText = buildEntryText(sealedDraft);
    expect(sealedDraftText).toContain("Locked letter — body hidden until");
    expect(sealedDraftText).not.toContain(SEALED_SENTINEL);
    const sealedDraftJsonRaw = buildEntryJson(sealedDraft);
    expect(sealedDraftJsonRaw).not.toContain(SEALED_SENTINEL);
    expect(JSON.parse(sealedDraftJsonRaw)).toMatchObject({
      locked: true,
      body: null,
    });
  });
});

describe("range Markdown/JSON/Print exports", () => {
  const entries = [published, draft, sealed, sealedDraft];

  it("labels drafts and lists sealed letters by open date without leaking bodies", () => {
    const markdown = buildRangeMarkdown(entries, "2026-12-01", "2026-12-31");
    expect(markdown).toContain("Status: Published");
    expect(markdown).toContain("Status: Draft");
    expect(markdown).toContain("## Sealed letters");
    expect(markdown).toContain("Sealed Letter");
    expect(markdown).toContain("Sealed Draft Letter");
    expect(markdown).toContain(formatUnlockDate(SEALED_UNLOCK_AT));
    expect(markdown).not.toContain(SEALED_SENTINEL);

    const jsonRaw = buildRangeJson(entries, "2026-12-01", "2026-12-31");
    expect(jsonRaw).not.toContain(SEALED_SENTINEL);
    const json = JSON.parse(jsonRaw) as {
      entries: Array<{ id: string; status: string; body: string | null }>;
      excludedSealedLetters: Array<Record<string, unknown>>;
    };
    expect(json.entries.find((entry) => entry.id === "draft")?.status).toBe("draft");
    expect(json.entries.find((entry) => entry.id === "published")?.status).toBe(
      "published",
    );
    expect(json.entries.find((entry) => entry.id === "sealed")?.body).toBeNull();
    expect(json.entries.find((entry) => entry.id === "sealed-draft")?.body).toBeNull();
    expect(json.excludedSealedLetters).toEqual([
      {
        id: "sealed",
        title: "Sealed Letter",
        entryDate: "2026-12-03",
        unlockAt: SEALED_UNLOCK_AT,
      },
      {
        id: "sealed-draft",
        title: "Sealed Draft Letter",
        entryDate: "2026-12-04",
        unlockAt: SEALED_UNLOCK_AT,
      },
    ]);
    expect(Object.keys(json.excludedSealedLetters[0]!)).not.toContain("body");

    const html = buildRangePrintHtml(entries, "2026-12-01", "2026-12-31");
    expect(html).toContain("Status: Draft");
    expect(html).toContain("Sealed letters excluded");
    expect(html).toContain("Sealed Letter");
    expect(html).toContain("Sealed Draft Letter");
    expect(html).toContain(formatUnlockDate(SEALED_UNLOCK_AT));
    expect(html).not.toContain(SEALED_SENTINEL);
  });

  it("explicitly notes when a range has no sealed letters", () => {
    expect(buildRangeMarkdown([published], "", "")).toContain(
      "No sealed letters in this range.",
    );
    const json = JSON.parse(buildRangeJson([published], "", "")) as {
      excludedSealedLetters: unknown[];
    };
    expect(json.excludedSealedLetters).toEqual([]);
    expect(buildRangePrintHtml([published], "", "")).toContain(
      "No sealed letters in this range.",
    );
  });
});

describe("range ZIP export", () => {
  it("exports labelled drafts, unique filenames, index, and sealed list without bodies", async () => {
    const bytes = await buildRangeZipBytes(
      [published, draft, sealed, sealedDraft],
      "2026-12-01",
      "2026-12-31",
    );
    const zip = await JSZip.loadAsync(bytes);
    const names = zipFileNames(zip);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining([
        "_index.md",
        "_sealed-letters-excluded.md",
        "2026-12-01__morning-pages.md",
        "2026-12-02__draft-idea__draft.md",
      ]),
    );
    expect(
      names.filter((name) => !name.startsWith("_")).some((name) => name.includes("sealed-letter")),
    ).toBe(false);
    expect(
      names.filter((name) => !name.startsWith("_")).some((name) => name.includes("2026-12-03")),
    ).toBe(false);
    expect(
      names.filter((name) => !name.startsWith("_")).some((name) => name.includes("2026-12-04")),
    ).toBe(false);

    const draftMarkdown = await zip.file("2026-12-02__draft-idea__draft.md")!.async("string");
    expect(draftMarkdown).toContain("Status: Draft");
    expect(draftMarkdown).toContain("Draft body text");

    const index = await zip.file("_index.md")!.async("string");
    expect(index).toContain("Entries exported: 2 (1 published, 1 draft)");
    expect(index).toContain("Sealed letters excluded: 2");
    expect(index).toContain("`2026-12-01__morning-pages.md`");
    expect(index).toContain("Status: Published");
    expect(index).toContain("`2026-12-02__draft-idea__draft.md`");
    expect(index).toContain("Status: Draft");

    const sealedList = await zip
      .file("_sealed-letters-excluded.md")!
      .async("string");
    expect(sealedList).toContain("Sealed Letter");
    expect(sealedList).toContain("Sealed Draft Letter");
    expect(sealedList).toContain("2026-12-03");
    expect(sealedList).toContain("2026-12-04");
    expect(sealedList).toContain(formatUnlockDate(SEALED_UNLOCK_AT));

    for (const name of names) {
      const content = await zip.file(name)!.async("string");
      expect(content).not.toContain(SEALED_SENTINEL);
    }
  });

  it("guarantees unique filenames after slugification and truncation", async () => {
    const longTitleA = `${"A very long journal title ".repeat(5)}One`;
    const longTitleB = `${"A very long journal title ".repeat(5)}Two`;
    const entries = [
      makeEntry({ id: "dup-1", entryDate: "2026-12-05", title: "Same Title", body: "One" }),
      makeEntry({ id: "dup-2", entryDate: "2026-12-05", title: "Same Title", body: "Two" }),
      makeEntry({ id: "draft-1", entryDate: "2026-12-06", title: "Same Title", body: "Three", isDraft: true }),
      makeEntry({ id: "draft-2", entryDate: "2026-12-06", title: "Same Title", body: "Four", isDraft: true }),
      makeEntry({ id: "long-1", entryDate: "2026-12-07", title: longTitleA, body: "Five" }),
      makeEntry({ id: "long-2", entryDate: "2026-12-07", title: longTitleB, body: "Six" }),
    ];
    const zip = await JSZip.loadAsync(await buildRangeZipBytes(entries, "", ""));
    const names = zipFileNames(zip);
    const longSlug = slugifyExportTitle(longTitleA);
    expect(longSlug).toBe(slugifyExportTitle(longTitleB));
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining([
        "2026-12-05__same-title.md",
        "2026-12-05__same-title-2.md",
        "2026-12-06__same-title__draft.md",
        "2026-12-06__same-title__draft-2.md",
        `2026-12-07__${longSlug}.md`,
        `2026-12-07__${longSlug}-2.md`,
      ]),
    );
  });

  it("handles an empty range and no sealed letters", async () => {
    const zip = await JSZip.loadAsync(await buildRangeZipBytes([], "", ""));
    expect(zipFileNames(zip).sort()).toEqual([
      "_index.md",
      "_sealed-letters-excluded.md",
    ]);
    expect(await zip.file("_index.md")!.async("string")).toContain(
      "Entries exported: 0 (0 published, 0 drafts)",
    );
    expect(await zip.file("_sealed-letters-excluded.md")!.async("string")).toContain(
      "No sealed letters in this range.",
    );
  });
});
