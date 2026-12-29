import type { JournalEntry } from "@/domain/journal";
import { deriveJournalTitle, resolveEntryFeelings } from "@/domain/journal-utils";

const MAX_EXPORT_SLUG_LENGTH = 60;
const ZIP_RESERVED_FILENAMES = ["_index.md", "_sealed-letters-excluded.md"];

export function isEntryLocked(entry: Pick<JournalEntry, "isLocked" | "unlockAt">): boolean {
  if (entry.isLocked) return true;
  if (!entry.unlockAt) return false;
  const at = Date.parse(entry.unlockAt);
  return Number.isFinite(at) && at > Date.now();
}

export function formatUnlockDate(unlockAt: string | null): string {
  if (!unlockAt) return "its unlock date";
  const date = new Date(unlockAt);
  if (Number.isNaN(date.getTime())) return unlockAt;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function entryTitle(entry: {
  title?: string | null;
  bodyPlain?: string | null;
  preview?: string;
  entryDate: string;
  isLocked?: boolean;
  unlockAt?: string | null;
}): string {
  const explicit = entry.title?.trim();
  if (explicit && explicit !== "Untitled entry") return explicit;
  // Never derive a title from body/preview text for a sealed letter.
  if (isEntryLocked(entry)) return deriveJournalTitle(null, "", entry.entryDate);
  const plain = entry.bodyPlain ?? entry.preview ?? "";
  return deriveJournalTitle(null, plain, entry.entryDate);
}

function entryStatus(entry: Pick<JournalEntry, "isDraft">): "Draft" | "Published" {
  return entry.isDraft ? "Draft" : "Published";
}

export function slugifyExportTitle(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_EXPORT_SLUG_LENGTH)
    .replace(/-+$/g, "");
  return slug || "entry";
}

export function entryTextFilename(entry: JournalEntry): string {
  const slug = slugifyExportTitle(entryTitle(entry));
  const draftMarker = entry.isDraft ? "__draft" : "";
  return `ethos-journal-${entry.entryDate}-${slug}${draftMarker}.txt`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export function buildEntryMarkdown(entry: JournalEntry): string {
  const lines: string[] = ["# Journal entry", ""];
  const title = entryTitle(entry);
  lines.push(`## ${entry.entryDate} — ${title}`);
  lines.push(`Status: ${entryStatus(entry)}`);
  const feelings = resolveEntryFeelings(entry.feelings, entry.feeling);
  if (feelings.length > 0) lines.push(`**Feelings:** ${feelings.join(", ")}`);
  if (typeof entry.feelingIntensity === "number") {
    lines.push(`**Feeling intensity:** ${entry.feelingIntensity}/5`);
  }
  if (typeof entry.energy === "number") lines.push(`**Energy:** ${entry.energy}/5`);
  if (entry.influences?.length) {
    lines.push(`**Influences:** ${entry.influences.join(", ")}`);
  }
  if (entry.tags.length > 0) {
    lines.push(`**Tags:** ${entry.tags.map((tag) => `#${tag}`).join(" ")}`);
  }
  lines.push("");
  if (isEntryLocked(entry)) {
    lines.push(`_Locked letter — body hidden until ${formatUnlockDate(entry.unlockAt ?? null)}._`);
  } else {
    lines.push(entry.body ?? "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildEntryText(entry: JournalEntry): string {
  const lines: string[] = [
    `${entry.entryDate} — ${entryTitle(entry)}`,
    `Status: ${entryStatus(entry)}`,
    "",
  ];
  if (isEntryLocked(entry)) {
    lines.push(`Locked letter — body hidden until ${formatUnlockDate(entry.unlockAt ?? null)}.`);
  } else {
    lines.push(entry.body ?? "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildEntryJson(entry: JournalEntry): string {
  const locked = isEntryLocked(entry);
  return JSON.stringify(
    {
      id: entry.id,
      entryDate: entry.entryDate,
      title: entryTitle(entry),
      status: entry.isDraft ? "draft" : "published",
      isDraft: Boolean(entry.isDraft),
      locked,
      unlockAt: entry.unlockAt ?? null,
      body: locked ? null : entry.body,
      feeling: entry.feeling ?? null,
      feelings: resolveEntryFeelings(entry.feelings, entry.feeling),
      feelingIntensity: entry.feelingIntensity ?? null,
      energy: entry.energy ?? null,
      influences: entry.influences ?? [],
      tags: entry.tags,
      isStarred: Boolean(entry.isStarred),
      isOneLine: Boolean(entry.isOneLine),
      linkedGoalId: entry.linkedGoalId ?? null,
      linkedHabitId: entry.linkedHabitId ?? null,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    },
    null,
    2,
  );
}

interface SealedLetterSummary {
  id: string;
  title: string;
  entryDate: string;
  unlockAt: string | null;
}

function sealedLetters(entries: JournalEntry[]): SealedLetterSummary[] {
  return entries
    .filter((entry) => isEntryLocked(entry))
    .map((entry) => ({
      id: entry.id,
      title: entryTitle(entry),
      entryDate: entry.entryDate,
      unlockAt: entry.unlockAt ?? null,
    }));
}

export function buildRangeMarkdown(
  entries: JournalEntry[],
  from: string,
  to: string,
): string {
  const lines: string[] = ["# Journal", ""];
  if (from || to) {
    lines.push(`_Range: ${from || "beginning"} to ${to || "today"}_`, "");
  }
  if (entries.length === 0) lines.push("_No entries in this range._");
  const sorted = [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  for (const entry of sorted) {
    const title = entry.title?.trim();
    lines.push(`## ${entry.entryDate}${title ? ` — ${title}` : ""}`);
    lines.push(`Status: ${entryStatus(entry)}`);
    const feelings = resolveEntryFeelings(entry.feelings, entry.feeling);
    if (feelings.length > 0) lines.push(`**Feelings:** ${feelings.join(", ")}`);
    if (typeof entry.energy === "number") lines.push(`**Energy:** ${entry.energy}/5`);
    if (entry.tags.length > 0) {
      lines.push(`**Tags:** ${entry.tags.map((tag) => `#${tag}`).join(" ")}`);
    }
    lines.push("");
    if (isEntryLocked(entry)) {
      lines.push(`_Locked letter — body hidden until ${formatUnlockDate(entry.unlockAt ?? null)}._`);
    } else {
      lines.push(entry.body ?? "");
    }
    lines.push("");
  }
  const sealed = sealedLetters(entries);
  lines.push("## Sealed letters", "");
  if (sealed.length === 0) {
    lines.push("No sealed letters in this range.");
  } else {
    for (const letter of sealed) {
      lines.push(
        `- ${letter.title} — entry ${letter.entryDate} — opens ${formatUnlockDate(letter.unlockAt)}`,
      );
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildRangeJson(entries: JournalEntry[], from: string, to: string): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      range: { from: from || null, to: to || null },
      entries: entries.map((entry) => {
        const locked = isEntryLocked(entry);
        return {
          id: entry.id,
          entryDate: entry.entryDate,
          title: entryTitle(entry),
          status: entry.isDraft ? "draft" : "published",
          isDraft: Boolean(entry.isDraft),
          locked,
          unlockAt: entry.unlockAt ?? null,
          body: locked ? null : entry.body,
          feeling: entry.feeling ?? null,
          feelings: resolveEntryFeelings(entry.feelings, entry.feeling),
          feelingIntensity: entry.feelingIntensity ?? null,
          energy: entry.energy ?? null,
          influences: entry.influences ?? [],
          tags: entry.tags,
          isStarred: Boolean(entry.isStarred),
          isOneLine: Boolean(entry.isOneLine),
          linkedGoalId: entry.linkedGoalId ?? null,
          linkedHabitId: entry.linkedHabitId ?? null,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
        };
      }),
      excludedSealedLetters: sealedLetters(entries),
    },
    null,
    2,
  );
}

export function buildRangePrintHtml(entries: JournalEntry[], from: string, to: string): string {
  const sorted = [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  const sections = sorted
    .map((entry) => {
      const locked = isEntryLocked(entry);
      const title = escapeHtml(entryTitle(entry));
      const body = locked
        ? `<p class="locked">Locked letter — body hidden until ${escapeHtml(
            formatUnlockDate(entry.unlockAt ?? null),
          )}.</p>`
        : `<pre>${escapeHtml(entry.body ?? "")}</pre>`;
      const feelings = resolveEntryFeelings(entry.feelings, entry.feeling);
      const meta: string[] = [`Status: ${entryStatus(entry)}`];
      if (feelings.length > 0) meta.push(`Feelings: ${escapeHtml(feelings.join(", "))}`);
      if (typeof entry.energy === "number") meta.push(`Energy: ${entry.energy}/5`);
      if (entry.tags.length > 0) {
        meta.push(`Tags: ${escapeHtml(entry.tags.map((tag) => `#${tag}`).join(" "))}`);
      }
      return `<article><h2>${escapeHtml(entry.entryDate)} — ${title}</h2>${
        meta.length > 0 ? `<p class="meta">${meta.join(" · ")}</p>` : ""
      }${body}</article>`;
    })
    .join("");
  const sealed = sealedLetters(entries);
  const sealedSection = `<section class="sealed"><h2>Sealed letters excluded</h2>${
    sealed.length === 0
      ? "<p>No sealed letters in this range.</p>"
      : `<ul>${sealed
          .map(
            (letter) =>
              `<li>${escapeHtml(letter.title)} — entry ${escapeHtml(
                letter.entryDate,
              )} — opens ${escapeHtml(formatUnlockDate(letter.unlockAt))}</li>`,
          )
          .join("")}</ul>`
  }</section>`;
  const range =
    from || to
      ? `<p class="meta">Range: ${escapeHtml(from || "beginning")} to ${escapeHtml(
          to || "today",
        )}</p>`
      : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Journal export</title><style>
body{font-family:Georgia,serif;color:#1c1b18;margin:2rem;line-height:1.55}
h1{font-size:1.75rem;margin:0 0 .5rem}
h2{font-size:1.1rem;margin:1.5rem 0 .25rem;break-after:avoid}
.meta{font-family:system-ui,sans-serif;font-size:.75rem;color:#6b6658;margin:0 0 .5rem}
pre{font-family:inherit;white-space:pre-wrap;word-wrap:break-word;margin:.5rem 0 0}
.locked{font-style:italic;color:#7a5c0e}
.sealed{margin-top:2rem;break-inside:avoid-page}
article{break-inside:avoid-page}
</style></head><body><h1>Journal</h1>${range}${
    sections || "<p>No entries in this range.</p>"
  }${sealedSection}</body></html>`;
}

function uniqueFilename(base: string, extension: string, used: Set<string>): string {
  let candidate = `${base}.${extension}`;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}-${suffix}.${extension}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function buildRangeZipPlan(
  entries: JournalEntry[],
  from: string,
  to: string,
): {
  files: Array<{ entry: JournalEntry; filename: string }>;
  index: string;
  sealed: string;
} {
  const sorted = [...entries].sort(
    (a, b) =>
      a.entryDate.localeCompare(b.entryDate) ||
      (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
      a.id.localeCompare(b.id),
  );
  const sealedEntries = sorted.filter((entry) => isEntryLocked(entry));
  const included = sorted.filter((entry) => !isEntryLocked(entry));
  const used = new Set(ZIP_RESERVED_FILENAMES.map((name) => name.toLowerCase()));
  const files = included.map((entry) => {
    const slug = slugifyExportTitle(entryTitle(entry));
    const draftSuffix = entry.isDraft ? "__draft" : "";
    const filename = uniqueFilename(
      `${entry.entryDate}__${slug}${draftSuffix}`,
      "md",
      used,
    );
    return { entry, filename };
  });

  const publishedCount = included.filter((entry) => !entry.isDraft).length;
  const draftCount = included.filter((entry) => entry.isDraft).length;
  const indexLines: string[] = ["# Journal export", ""];
  if (from || to) {
    indexLines.push(`Range: ${from || "beginning"} to ${to || "today"}`, "");
  }
  indexLines.push(
    `Entries exported: ${included.length} (${publishedCount} published, ${draftCount} ${
      draftCount === 1 ? "draft" : "drafts"
    })`,
  );
  indexLines.push(`Sealed letters excluded: ${sealedEntries.length}`, "", "## Files", "");
  if (files.length === 0) {
    indexLines.push("_No entries in this range._");
  } else {
    for (const file of files) {
      indexLines.push(
        `- \`${file.filename}\` — ${file.entry.entryDate} — ${entryTitle(
          file.entry,
        )} — Status: ${entryStatus(file.entry)}`,
      );
    }
  }
  indexLines.push("");

  const sealedLines: string[] = ["# Sealed letters excluded", ""];
  if (sealedEntries.length === 0) {
    sealedLines.push("No sealed letters in this range.");
  } else {
    sealedLines.push(
      "These letters are not included. Their bodies open on the dates below.",
      "",
    );
    for (const entry of sealedEntries) {
      sealedLines.push(
        `- ${entryTitle(entry)} — entry ${entry.entryDate} — opens ${formatUnlockDate(
          entry.unlockAt ?? null,
        )}`,
      );
    }
  }
  sealedLines.push("");

  return {
    files,
    index: indexLines.join("\n"),
    sealed: sealedLines.join("\n"),
  };
}

export interface JournalZipArchive {
  file(name: string, content: string): unknown;
  generateAsync(options: { type: "uint8array" }): Promise<Uint8Array>;
}

type JournalZipConstructor = new () => JournalZipArchive;

export async function buildRangeZipBytes(
  entries: JournalEntry[],
  from: string,
  to: string,
  ZipConstructor?: JournalZipConstructor,
): Promise<Uint8Array> {
  const Ctor = ZipConstructor ?? (await import("jszip")).default;
  const zip = new Ctor();
  const plan = buildRangeZipPlan(entries, from, to);
  zip.file("_index.md", plan.index);
  zip.file("_sealed-letters-excluded.md", plan.sealed);
  for (const file of plan.files) {
    zip.file(file.filename, buildEntryMarkdown(file.entry));
  }
  return zip.generateAsync({ type: "uint8array" });
}
