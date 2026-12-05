export const DAILY_REFLECTION_PROMPTS = [
  { id: "accomplished", label: "What did I accomplish today?" },
  { id: "missed", label: "What did I fail to complete?" },
  { id: "learned", label: "What did I learn today?" },
  { id: "better", label: "What could I have done better?" },
  { id: "grateful", label: "What am I grateful for?" },
  { id: "tomorrow", label: "What are my priorities for tomorrow?" },
] as const;

export type DailyReflectionPromptId = (typeof DAILY_REFLECTION_PROMPTS)[number]["id"];
export type DailyReflectionAnswers = Record<DailyReflectionPromptId, string>;

export const EMPTY_REFLECTION_ANSWERS: DailyReflectionAnswers = {
  accomplished: "",
  missed: "",
  learned: "",
  better: "",
  grateful: "",
  tomorrow: "",
};

export function parseReflectionAnswers(note: string | null | undefined): {
  answers: DailyReflectionAnswers;
  legacyNote: string | null;
} {
  if (!note?.trim()) return { answers: { ...EMPTY_REFLECTION_ANSWERS }, legacyNote: null };
  try {
    const parsed = JSON.parse(note) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { answers: { ...EMPTY_REFLECTION_ANSWERS }, legacyNote: note };
    }
    const obj = parsed as Record<string, unknown>;
    // Accept structured format { v: 2, answers: { ... } } or direct keys.
    const raw = (obj.answers && typeof obj.answers === "object" && !Array.isArray(obj.answers))
      ? (obj.answers as Record<string, unknown>)
      : obj;
    const answers = { ...EMPTY_REFLECTION_ANSWERS };
    let hasAny = false;
    for (const prompt of DAILY_REFLECTION_PROMPTS) {
      const value = raw[prompt.id];
      if (typeof value === "string") {
        answers[prompt.id] = value;
        if (value.trim()) hasAny = true;
      }
    }
    if (hasAny || obj.v === 2) return { answers, legacyNote: null };
    return { answers: { ...EMPTY_REFLECTION_ANSWERS }, legacyNote: note };
  } catch {
    return { answers: { ...EMPTY_REFLECTION_ANSWERS }, legacyNote: note };
  }
}

export function serializeReflectionAnswers(answers: DailyReflectionAnswers): string | null {
  const cleaned: DailyReflectionAnswers = { ...EMPTY_REFLECTION_ANSWERS };
  let hasAny = false;
  for (const prompt of DAILY_REFLECTION_PROMPTS) {
    const value = answers[prompt.id].trim();
    cleaned[prompt.id] = value;
    if (value) hasAny = true;
  }
  if (!hasAny) return null;
  return JSON.stringify({ v: 2, answers: cleaned });
}

export function reflectionSummary(note: string | null | undefined): string | null {
  const { answers, legacyNote } = parseReflectionAnswers(note);
  if (legacyNote) return legacyNote.trim() || null;
  for (const prompt of DAILY_REFLECTION_PROMPTS) {
    const value = answers[prompt.id].trim();
    if (value) return value;
  }
  return null;
}

export function hasReflectionContent(note: string | null | undefined): boolean {
  return reflectionSummary(note) !== null;
}
