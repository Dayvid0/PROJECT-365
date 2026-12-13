import type { JournalEntry } from "@/domain/journal";

export interface JournalFields {
  entryDate: string;
  title: string;
  body: string;
  feeling: string;
  tags: string;
}

export interface JournalEditor {
  entryId: string | null;
  fields: JournalFields;
  baseline: JournalFields;
}

export interface JournalDraft {
  editor: JournalEditor;
  query: string;
  tag: string;
  importWeek: string;
}

export function journalEditor(date: string, entry?: JournalEntry): JournalEditor {
  const fields = entry
    ? { entryDate: entry.entryDate, title: entry.title ?? "", body: entry.body, feeling: entry.feeling ?? "", tags: entry.tags.join(", ") }
    : { entryDate: date, title: "", body: "", feeling: "", tags: "" };
  return { entryId: entry?.id ?? null, fields, baseline: fields };
}

export function isDirtyJournal(editor: JournalEditor): boolean {
  const { fields, baseline } = editor;
  return fields.entryDate !== baseline.entryDate || fields.title !== baseline.title ||
    fields.body !== baseline.body || fields.feeling !== baseline.feeling || fields.tags !== baseline.tags;
}
