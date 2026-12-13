export const JOURNAL_SOURCES = ["manual", "weekly_review"] as const;
export type JournalSource = (typeof JOURNAL_SOURCES)[number];

export const JOURNAL_FEELINGS = ["calm", "grateful", "tired", "anxious", "hopeful"] as const;
export type JournalFeeling = (typeof JOURNAL_FEELINGS)[number];

export interface JournalEntry {
  id: string;
  userId: string;
  entryDate: string;
  title: string | null;
  body: string;
  feeling: JournalFeeling | null;
  tags: string[];
  source: JournalSource;
  sourceWeekStart: string | null;
  createdAt: string;
  updatedAt: string;
}

export function normalizeJournalTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase();
    if (!tag || tag.length > 40 || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}
