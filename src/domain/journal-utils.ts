import {
  JOURNAL_FEELINGS,
  JOURNAL_HEATMAP_THRESHOLDS,
  type JournalFeeling,
  type JournalHighlightSegment,
  type JournalInsight,
} from "./journal";

const DAY_MS = 86_400_000;
const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strip Markdown syntax and any HTML tags, leaving readable plain text. */
export function stripMarkdownToPlain(body: string): string {
  if (!body) return "";
  let text = body.replace(/\r\n?/g, "\n");
  // Dangerous blocks go entirely, including their content.
  text = text.replace(
    /<(script|style|iframe|object|embed|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    " "
  );
  // Keep block boundaries readable before stripping tags.
  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr)>/gi, "\n");
  // Images keep their alt text; links keep their label.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // Code fences and inline code keep their inner text.
  text = text.replace(/```[^\n`]*\n?/g, "").replace(/```/g, "");
  text = text.replace(/`([^`]*)`/g, "$1");
  // Headings, blockquotes, horizontal rules and list markers.
  text = text.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "");
  text = text.replace(/^[ \t]{0,3}>[ \t]?/gm, "");
  text = text.replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "");
  text = text.replace(/^([ \t]*)[-*+][ \t]+/gm, "$1");
  text = text.replace(/^([ \t]*)\d+[.)][ \t]+/gm, "$1");
  // Emphasis and strikethrough markers.
  text = text.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2");
  text = text.replace(/(?<![A-Za-z0-9])(\*|_)(?=\S)(.*?\S)\1(?![A-Za-z0-9])/g, "$2");
  text = text.replace(/~~([\s\S]*?\S)~~/g, "$1");
  // Any remaining HTML tags.
  text = text.replace(/<[^>]*>/g, "");
  // A small set of common entities.
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  text = text.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
  return text.trim();
}

/** Remove scripts, HTML tags and control characters without touching normal text. */
export function sanitizeJournalText(input: string): string {
  if (!input) return "";
  let text = input.replace(/\r\n?/g, "\n");
  text = text.replace(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    ""
  );
  text = text.replace(/<!--[\s\S]*?-->/g, "");
  text = text.replace(/<[^>]*>/g, "");
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return text;
}

const WORD_CHAR_RE = /[\p{L}\p{N}\p{M}]/u;
const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

function isEmojiModifier(ch: string): boolean {
  const cp = ch.codePointAt(0);
  return cp != null && cp >= 0x1f3fb && cp <= 0x1f3ff;
}

/**
 * Count words in plain text. Latin/Arabic/Cyrillic-like scripts count a run of
 * letters as one word; Han/kana count per character (no word spaces); emoji
 * sequences (ZWJ, skin-tone modifiers) count once; punctuation is ignored.
 */
export function countWords(plain: string): number {
  if (!plain) return 0;
  let count = 0;
  let inWord = false;
  let emojiActive = false;
  let joinNextEmoji = false;

  for (const ch of plain) {
    if (ch === "\u200D") {
      if (emojiActive) joinNextEmoji = true;
      inWord = false;
      continue;
    }
    if (ch === "\uFE0F" || isEmojiModifier(ch)) {
      continue;
    }
    if (EMOJI_RE.test(ch)) {
      if (emojiActive && joinNextEmoji) {
        joinNextEmoji = false;
        continue;
      }
      count += 1;
      emojiActive = true;
      joinNextEmoji = false;
      inWord = false;
      continue;
    }
    emojiActive = false;
    joinNextEmoji = false;
    if (CJK_CHAR_RE.test(ch)) {
      count += 1;
      inWord = false;
      continue;
    }
    if (WORD_CHAR_RE.test(ch)) {
      if (!inWord) {
        count += 1;
        inWord = true;
      }
      continue;
    }
    if (inWord && (ch === "'" || ch === "’" || ch === "-")) {
      continue;
    }
    inWord = false;
  }
  return count;
}

function parseDateKey(value: string): { year: number; month: number; day: number } | null {
  const match = DATE_KEY_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function dateKeyToUtcDay(value: string): number {
  const parts = parseDateKey(value);
  if (!parts) return Number.NaN;
  return Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS;
}

function utcDayToDateKey(day: number): string {
  const date = new Date(day * DAY_MS);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${dayOfMonth}`;
}

function weekdayForDateKey(entryDate: string): string {
  const parts = parseDateKey(entryDate);
  if (!parts) return "Journal";
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return WEEKDAY_NAMES[weekday] ?? "Journal";
}

function truncateAtWordBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 0) return "";
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > Math.floor(maxChars * 0.4) ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[\s,;:.-]+$/u, "").trimEnd();
}

/**
 * Resolve the display title for an entry. Falls back to the first sentence of
 * the plain body, then to the weekday of the entry date. Never returns
 * "Untitled entry".
 */
export function deriveJournalTitle(
  title: string | null | undefined,
  bodyPlain: string,
  entryDate: string
): string {
  const explicit = title?.trim();
  if (explicit) return explicit;

  const plain = bodyPlain.trim();
  if (plain) {
    const firstLine = plain.split("\n").find((line) => line.trim().length > 0) ?? "";
    const sentenceMatch = firstLine.match(/^([\s\S]*?[.!?。！？])(?=\s|$)/);
    const candidate = (sentenceMatch?.[1] ?? firstLine)
      .replace(/\s+/g, " ")
      .trim();
    if (candidate) {
      if (candidate.length <= 60) return candidate;
      return `${truncateAtWordBoundary(candidate, 60)}…`;
    }
  }

  return weekdayForDateKey(entryDate);
}

/** Short plain-text preview for list cards. */
export function deriveJournalPreview(bodyPlain: string, maxChars = 160): string {
  const collapsed = bodyPlain.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  const limit = Math.max(2, Math.floor(maxChars));
  if (collapsed.length <= limit) return collapsed;
  return `${truncateAtWordBoundary(collapsed, limit - 1)}…`;
}

/** Lowercase, trim, strip leading hashes, dedupe, cap at 10 tags / 30 chars each. */
export function normalizeJournalTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    let tag = raw.trim().toLowerCase();
    while (tag.startsWith("#")) tag = tag.slice(1).trim();
    if (!tag) continue;
    if (tag.length > 30) tag = tag.slice(0, 30).trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= 10) break;
  }
  return out;
}

/** Map a day's word count to a heatmap level 0..4. */
export function heatmapLevelForWords(wordCount: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 0;
  const [, level1Max, level2Max, level3Max] = JOURNAL_HEATMAP_THRESHOLDS;
  if (wordCount <= level1Max) return 1;
  if (wordCount <= level2Max) return 2;
  if (wordCount <= level3Max) return 3;
  return 4;
}

/** Merge multi-feeling values with the legacy single-feeling column. */
export function resolveEntryFeelings(
  feelings: readonly string[] | null | undefined,
  legacyFeeling: string | null | undefined
): JournalFeeling[] {
  const valid = new Set<string>(JOURNAL_FEELINGS);
  const found = new Set<JournalFeeling>();
  for (const raw of feelings ?? []) {
    if (valid.has(raw)) found.add(raw as JournalFeeling);
  }
  if (legacyFeeling && valid.has(legacyFeeling)) {
    found.add(legacyFeeling as JournalFeeling);
  }
  return JOURNAL_FEELINGS.filter((feeling) => found.has(feeling));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Split plain text into plain/matched segments for safe rendering. Never emits
 * HTML: callers render each `text` as a text node.
 */
export function buildHighlightSegments(
  plain: string,
  query: string,
  maxWindowChars = 160
): JournalHighlightSegment[] {
  if (!plain) return [];
  const windowSize = Math.max(1, Math.floor(maxWindowChars));
  const terms = Array.from(
    new Set(
      query
        .trim()
        .split(/\s+/)
        .map((term) => term.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => b.length - a.length);

  const clippedWindow = (text: string): string => {
    if (text.length <= windowSize) return text;
    const slice = text.slice(0, Math.max(1, windowSize - 1)).trimEnd();
    return `${slice}…`;
  };

  if (terms.length === 0) {
    return [{ text: clippedWindow(plain), match: false }];
  }

  const pattern = new RegExp(terms.map(escapeRegExp).join("|"), "giu");
  const matches: Array<{ start: number; end: number }> = [];
  for (const match of plain.matchAll(pattern)) {
    if (match.index == null || match[0].length === 0) continue;
    matches.push({ start: match.index, end: match.index + match[0].length });
  }

  if (matches.length === 0) {
    return [{ text: clippedWindow(plain), match: false }];
  }

  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const match of matches) {
    const last = merged[merged.length - 1];
    if (last && match.start <= last.end) {
      last.end = Math.max(last.end, match.end);
    } else {
      merged.push({ ...match });
    }
  }

  const first = merged[0]!;
  let start = 0;
  let end = plain.length;
  if (plain.length > windowSize) {
    start = Math.max(0, first.start - Math.floor(windowSize / 3));
    end = Math.min(plain.length, start + windowSize);
    if (end - start < windowSize) start = Math.max(0, end - windowSize);
    if (first.end > end) {
      end = Math.min(plain.length, first.end);
      start = Math.max(0, end - windowSize);
    }
  }

  const segments: JournalHighlightSegment[] = [];
  let cursor = start;
  for (const match of merged) {
    if (match.end <= start) continue;
    if (match.start >= end) break;
    const matchStart = Math.max(match.start, start);
    const matchEnd = Math.min(match.end, end);
    if (matchStart > cursor) {
      segments.push({ text: plain.slice(cursor, matchStart), match: false });
    }
    if (matchEnd > matchStart) {
      segments.push({ text: plain.slice(matchStart, matchEnd), match: true });
    }
    cursor = matchEnd;
  }
  if (cursor < end) {
    segments.push({ text: plain.slice(cursor, end), match: false });
  }

  if (start > 0) {
    const firstSegment = segments[0];
    if (firstSegment && !firstSegment.match) firstSegment.text = `…${firstSegment.text}`;
    else segments.unshift({ text: "…", match: false });
  }
  if (end < plain.length) {
    const lastSegment = segments[segments.length - 1];
    if (lastSegment && !lastSegment.match) lastSegment.text = `${lastSegment.text}…`;
    else segments.push({ text: "…", match: false });
  }
  return segments;
}

export interface JournalStreakParams {
  entryDates: readonly string[];
  habitDates: readonly string[];
  frozenDates: readonly string[];
  todayLocal: string;
  freezesPerMonth: number;
}

export interface JournalStreakResult {
  currentStreak: number;
  longestStreak: number;
  freezesUsedThisMonth: number;
  freezesRemaining: number;
  autoFreezeDatesToCreate: string[];
}

function cleanDateKeys(values: readonly string[]): string[] {
  const set = new Set<string>();
  for (const value of values) {
    if (parseDateKey(value)) set.add(value);
  }
  return [...set].sort();
}

function monthKeyOf(dateKey: string): string {
  return dateKey.slice(0, 7);
}

/**
 * Pure journal streak calculation on local YYYY-MM-DD keys. Uses UTC calendar
 * arithmetic so DST transitions never skip or duplicate a day.
 */
export function computeJournalStreaks(params: JournalStreakParams): JournalStreakResult {
  const entries = cleanDateKeys(params.entryDates);
  const habits = cleanDateKeys(params.habitDates);
  const frozenInput = cleanDateKeys(params.frozenDates);
  const todayKey = parseDateKey(params.todayLocal)
    ? params.todayLocal
    : utcDayToDateKey(Math.floor(Date.now() / DAY_MS));
  const freezesPerMonth = Math.max(0, Math.floor(params.freezesPerMonth || 0));

  const activeDates = new Set<string>([...entries, ...habits]);
  const frozenDates = new Set<string>(frozenInput);
  const usedByMonth = new Map<string, number>();
  for (const frozen of frozenInput) {
    const month = monthKeyOf(frozen);
    usedByMonth.set(month, (usedByMonth.get(month) ?? 0) + 1);
  }

  const activeDays = [...activeDates].map(dateKeyToUtcDay).sort((a, b) => a - b);
  const autoFreezeDatesToCreate: string[] = [];

  let currentStreak = 0;
  const todayDay = dateKeyToUtcDay(todayKey);
  const anchorDay = activeDates.has(todayKey) ? todayDay : todayDay - 1;
  const hasActiveAtOrBeforeAnchor = activeDays.some((day) => day <= anchorDay);

  if (hasActiveAtOrBeforeAnchor) {
    const knownDays = [
      ...activeDates,
      ...frozenDates,
    ].map(dateKeyToUtcDay);
    const minKnownDay = Math.min(...knownDays);
    let cursor = anchorDay;
    while (cursor >= minKnownDay) {
      const key = utcDayToDateKey(cursor);
      if (activeDates.has(key) || frozenDates.has(key)) {
        currentStreak += 1;
        cursor -= 1;
        continue;
      }
      // Auto-freeze only bridges toward an earlier active day; never invents
      // a streak before the first entry.
      const hasEarlierActive = activeDays.some((day) => day < cursor);
      if (!hasEarlierActive) break;
      const month = monthKeyOf(key);
      const used = usedByMonth.get(month) ?? 0;
      if (used >= freezesPerMonth) break;
      frozenDates.add(key);
      usedByMonth.set(month, used + 1);
      autoFreezeDatesToCreate.push(key);
      currentStreak += 1;
      cursor -= 1;
    }
  }

  // Longest streak across all activity (plus explicit and newly planned freezes).
  const coveredDays = [
    ...new Set(
      [...activeDates, ...frozenDates].map(dateKeyToUtcDay)
    ),
  ].sort((a, b) => a - b);
  let longestStreak = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of coveredDays) {
    if (previous != null && day === previous + 1) run += 1;
    else run = 1;
    if (run > longestStreak) longestStreak = run;
    previous = day;
  }

  const currentMonth = monthKeyOf(todayKey);
  const existingFrozenThisMonth = frozenInput.filter(
    (date) => monthKeyOf(date) === currentMonth
  ).length;
  const autoFrozenThisMonth = autoFreezeDatesToCreate.filter(
    (date) => monthKeyOf(date) === currentMonth
  ).length;
  const freezesUsedThisMonth = existingFrozenThisMonth + autoFrozenThisMonth;
  const freezesRemaining = Math.max(0, freezesPerMonth - freezesUsedThisMonth);

  autoFreezeDatesToCreate.sort();
  return {
    currentStreak,
    longestStreak,
    freezesUsedThisMonth,
    freezesRemaining,
    autoFreezeDatesToCreate,
  };
}

export interface JournalMoodObservation {
  date: string;
  positive: boolean;
}

export interface HabitMoodObservation {
  habitId: string;
  habitName?: string | null;
  date: string;
  completed: boolean;
}

export interface HabitMoodCorrelationParams {
  moodDays: readonly JournalMoodObservation[];
  habitDays: readonly HabitMoodObservation[];
  habits?: ReadonlyArray<{ id: string; name: string }>;
}

const HABIT_MOOD_RULE = {
  minOverlappingDays: 20,
  minCompletedDays: 8,
  minNotCompletedDays: 8,
  minGapPercentagePoints: 15,
  maxInsights: 2,
} as const;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Deterministic habit/mood association rule: compare positive-mood rates on
 * completed vs not-completed days for each habit. Requires >=20 overlapping
 * days, >=8 days in each group, and a >=15 percentage-point gap; returns at
 * most the 2 strongest associations.
 */
export function computeHabitMoodCorrelation(
  params: HabitMoodCorrelationParams
): JournalInsight[] {
  const moodByDate = new Map<string, boolean>();
  for (const day of params.moodDays) {
    if (!parseDateKey(day.date)) continue;
    moodByDate.set(day.date, day.positive);
  }

  const habitNames = new Map<string, string>();
  for (const habit of params.habits ?? []) habitNames.set(habit.id, habit.name);

  const observations = new Map<string, Map<string, boolean>>();
  for (const day of params.habitDays) {
    if (!parseDateKey(day.date)) continue;
    if (!habitNames.has(day.habitId) && day.habitName) {
      habitNames.set(day.habitId, day.habitName);
    }
    let perHabit = observations.get(day.habitId);
    if (!perHabit) {
      perHabit = new Map<string, boolean>();
      observations.set(day.habitId, perHabit);
    }
    perHabit.set(day.date, (perHabit.get(day.date) ?? false) || day.completed);
  }

  const candidates: Array<{
    habitId: string;
    habitName: string;
    overlappingDays: number;
    completedDays: number;
    notCompletedDays: number;
    completedPositiveRate: number;
    notCompletedPositiveRate: number;
    gapPercentagePoints: number;
  }> = [];

  for (const [habitId, perHabit] of observations) {
    let overlappingDays = 0;
    let completedDays = 0;
    let notCompletedDays = 0;
    let completedPositive = 0;
    let notCompletedPositive = 0;

    for (const [date, completed] of perHabit) {
      const positive = moodByDate.get(date);
      if (positive === undefined) continue;
      overlappingDays += 1;
      if (completed) {
        completedDays += 1;
        if (positive) completedPositive += 1;
      } else {
        notCompletedDays += 1;
        if (positive) notCompletedPositive += 1;
      }
    }

    if (overlappingDays < HABIT_MOOD_RULE.minOverlappingDays) continue;
    if (completedDays < HABIT_MOOD_RULE.minCompletedDays) continue;
    if (notCompletedDays < HABIT_MOOD_RULE.minNotCompletedDays) continue;

    const completedRate = completedPositive / completedDays;
    const notCompletedRate = notCompletedPositive / notCompletedDays;
    const gapPercentagePoints = Math.abs(completedRate - notCompletedRate) * 100;
    if (gapPercentagePoints + 1e-9 < HABIT_MOOD_RULE.minGapPercentagePoints) continue;

    candidates.push({
      habitId,
      habitName: habitNames.get(habitId) ?? habitId,
      overlappingDays,
      completedDays,
      notCompletedDays,
      completedPositiveRate: completedRate,
      notCompletedPositiveRate: notCompletedRate,
      gapPercentagePoints,
    });
  }

  candidates.sort(
    (a, b) =>
      b.gapPercentagePoints - a.gapPercentagePoints ||
      b.overlappingDays - a.overlappingDays ||
      a.habitId.localeCompare(b.habitId)
  );

  return candidates.slice(0, HABIT_MOOD_RULE.maxInsights).map((candidate) => {
    const completedHigher =
      candidate.completedPositiveRate >= candidate.notCompletedPositiveRate;
    const completedPct = roundTo(candidate.completedPositiveRate * 100, 1);
    const notCompletedPct = roundTo(candidate.notCompletedPositiveRate * 100, 1);
    return {
      id: `habit-mood:${candidate.habitId}`,
      kind: "habit_mood",
      title:
        completedHigher
          ? `${candidate.habitName} tends to show up on brighter days`
          : `${candidate.habitName} and harder days seem linked`,
      body: `You marked your mood positive on ${completedPct}% of days you completed ${candidate.habitName}, compared with ${notCompletedPct}% of days you did not.`,
      metadata: {
        rule: "habit_mood_v1",
        habitId: candidate.habitId,
        habitName: candidate.habitName,
        overlappingDays: candidate.overlappingDays,
        completedDays: candidate.completedDays,
        notCompletedDays: candidate.notCompletedDays,
        completedPositiveRate: completedPct,
        notCompletedPositiveRate: notCompletedPct,
        gapPercentagePoints: roundTo(candidate.gapPercentagePoints, 1),
        completedHigher,
        minOverlappingDays: HABIT_MOOD_RULE.minOverlappingDays,
        minCompletedDays: HABIT_MOOD_RULE.minCompletedDays,
        minNotCompletedDays: HABIT_MOOD_RULE.minNotCompletedDays,
        minGapPercentagePoints: HABIT_MOOD_RULE.minGapPercentagePoints,
      },
    };
  });
}

export interface JournalMoodDayInput {
  date: string;
  feelings: readonly string[];
}

export interface AnxiousTimeOfMonthParams {
  days: readonly JournalMoodDayInput[];
}

const ANXIOUS_RULE = {
  minAnxiousDays: 6,
  minRatio: 1.5,
} as const;

const MONTH_BUCKETS = [
  { id: "early", label: "early in the month", start: 1, end: 10 },
  { id: "mid", label: "mid-month", start: 11, end: 20 },
  { id: "late", label: "late in the month", start: 21, end: 31 },
] as const;

/**
 * Deterministic time-of-month rule: find a day-of-month bucket (1–10, 11–20,
 * 21–31) whose anxious-day rate is at least 1.5× all other days combined and
 * contains at least 6 anxious days.
 */
export function computeAnxiousTimeOfMonth(
  params: AnxiousTimeOfMonthParams
): JournalInsight[] {
  const anxiousByDate = new Map<string, boolean>();
  for (const day of params.days) {
    const parts = parseDateKey(day.date);
    if (!parts) continue;
    const anxious = day.feelings.some((feeling) => feeling === "anxious");
    anxiousByDate.set(day.date, (anxiousByDate.get(day.date) ?? false) || anxious);
  }

  const bucketStats = MONTH_BUCKETS.map((bucket) => ({
    ...bucket,
    totalDays: 0,
    anxiousDays: 0,
  }));
  for (const [date, anxious] of anxiousByDate) {
    const parts = parseDateKey(date)!;
    const bucket = bucketStats.find(
      (candidate) => parts.day >= candidate.start && parts.day <= candidate.end
    );
    if (!bucket) continue;
    bucket.totalDays += 1;
    if (anxious) bucket.anxiousDays += 1;
  }

  const totalDays = bucketStats.reduce((sum, bucket) => sum + bucket.totalDays, 0);
  const totalAnxious = bucketStats.reduce((sum, bucket) => sum + bucket.anxiousDays, 0);
  if (totalDays === 0) return [];

  let best: {
    bucket: (typeof bucketStats)[number];
    rate: number;
    otherRate: number;
    ratio: number;
  } | null = null;

  for (const bucket of bucketStats) {
    if (bucket.totalDays === 0) continue;
    if (bucket.anxiousDays < ANXIOUS_RULE.minAnxiousDays) continue;
    const rate = bucket.anxiousDays / bucket.totalDays;
    const otherDays = totalDays - bucket.totalDays;
    const otherAnxious = totalAnxious - bucket.anxiousDays;
    const otherRate = otherDays > 0 ? otherAnxious / otherDays : 0;
    const ratio = otherRate > 0 ? rate / otherRate : rate > 0 ? Infinity : 0;
    if (otherRate > 0) {
      if (rate + 1e-9 < otherRate * ANXIOUS_RULE.minRatio) continue;
    } else if (rate <= 0) {
      continue;
    }
    if (
      !best ||
      ratio > best.ratio ||
      (ratio === best.ratio && rate > best.rate)
    ) {
      best = { bucket, rate, otherRate, ratio };
    }
  }

  if (!best) return [];
  const bucketPct = roundTo(best.rate * 100, 1);
  const otherPct = roundTo(best.otherRate * 100, 1);
  const ratioValue = Number.isFinite(best.ratio) ? roundTo(best.ratio, 2) : null;
  return [
    {
      id: "anxious-time-of-month",
      kind: "anxious_time_of_month",
      title: `Anxious days cluster ${best.bucket.label}`,
      body: `You felt anxious on ${bucketPct}% of days ${best.bucket.label}, compared with ${otherPct}% across the rest of the month.`,
      metadata: {
        rule: "anxious_time_of_month_v1",
        bucket: best.bucket.id,
        bucketLabel: best.bucket.label,
        bucketAnxiousDays: best.bucket.anxiousDays,
        bucketTotalDays: best.bucket.totalDays,
        bucketAnxiousRate: bucketPct,
        otherAnxiousRate: otherPct,
        ratio: ratioValue,
        minAnxiousDays: ANXIOUS_RULE.minAnxiousDays,
        minRatio: ANXIOUS_RULE.minRatio,
      },
    },
  ];
}
