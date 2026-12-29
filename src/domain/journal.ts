export const JOURNAL_SOURCES = ["manual", "weekly_review"] as const;
export type JournalSource = (typeof JOURNAL_SOURCES)[number];

export const JOURNAL_FEELINGS = ["calm", "grateful", "tired", "anxious", "hopeful"] as const;
export type JournalFeeling = (typeof JOURNAL_FEELINGS)[number];

export const JOURNAL_INFLUENCES = ["work", "sleep", "people", "money", "health"] as const;
export type JournalInfluence = (typeof JOURNAL_INFLUENCES)[number];

export const JOURNAL_PROMPT_CATEGORIES = [
  "gratitude",
  "work",
  "relationships",
  "energy",
  "tomorrow",
] as const;
export type JournalPromptCategory = (typeof JOURNAL_PROMPT_CATEGORIES)[number];

/** Heatmap word-count bucketing boundaries: 0, 1..20, 21..80, 81..200, 201+. */
export const JOURNAL_HEATMAP_THRESHOLDS = [0, 20, 80, 200] as const;

export type JournalTemplateId =
  | "morning_intention"
  | "evening_wind_down"
  | "weekly_review"
  | "something_went_wrong"
  | "blank";

export interface JournalTemplate {
  id: JournalTemplateId;
  name: string;
  description: string;
  body: string;
}

export const JOURNAL_TEMPLATES: readonly JournalTemplate[] = [
  {
    id: "morning_intention",
    name: "Morning intention",
    description: "Set a gentle direction for the day ahead.",
    body: [
      "Today I want to feel:",
      "",
      "One thing I am looking forward to:",
      "",
      "One small intention for today:",
    ].join("\n"),
  },
  {
    id: "evening_wind_down",
    name: "Evening wind-down",
    description: "Close the day softly and notice what mattered.",
    body: [
      "Three things from today I want to keep:",
      "",
      "What took the most out of me:",
      "",
      "What I want to let go of before sleep:",
    ].join("\n"),
  },
  {
    id: "weekly_review",
    name: "Weekly review",
    description: "Look back on the week with kindness.",
    body: [
      "This week in a few words:",
      "",
      "A moment I was proud of:",
      "",
      "What felt hard, and what helped:",
      "",
      "What I want to carry into next week:",
    ].join("\n"),
  },
  {
    id: "something_went_wrong",
    name: "Something went wrong",
    description: "Make space for a hard moment without judgment.",
    body: [
      "What happened:",
      "",
      "How I felt:",
      "",
      "What I need right now:",
      "",
      "What I might do differently next time:",
    ].join("\n"),
  },
  {
    id: "blank",
    name: "Blank page",
    description: "Start with an empty page.",
    body: "",
  },
];

export interface JournalPrompt {
  id: string;
  category: JournalPromptCategory;
  text: string;
}

/** Seed/fallback copy of the 40 prompts inserted by migration 0036. */
export const JOURNAL_DEFAULT_PROMPTS: readonly JournalPrompt[] = [
  { id: "gratitude-1", category: "gratitude", text: "What are three small things that made today feel good?" },
  { id: "gratitude-2", category: "gratitude", text: "Who are you grateful for right now, and why?" },
  { id: "gratitude-3", category: "gratitude", text: "What part of your day would you like to remember?" },
  { id: "gratitude-4", category: "gratitude", text: "What comfort did you notice today that you usually overlook?" },
  { id: "gratitude-5", category: "gratitude", text: "What is something your past self would be glad you have now?" },
  { id: "gratitude-6", category: "gratitude", text: "What did someone do for you recently that you appreciate?" },
  { id: "gratitude-7", category: "gratitude", text: "What made you smile today, even briefly?" },
  { id: "gratitude-8", category: "gratitude", text: "What is one thing you are thankful for in your body or health today?" },
  { id: "work-1", category: "work", text: "What felt meaningful in your work today?" },
  { id: "work-2", category: "work", text: "What is one thing you want to finish tomorrow?" },
  { id: "work-3", category: "work", text: "What drained your focus today, and what helped it return?" },
  { id: "work-4", category: "work", text: "What did you learn at work today?" },
  { id: "work-5", category: "work", text: "Where did you make progress, even if it was small?" },
  { id: "work-6", category: "work", text: "What would make tomorrow at work feel lighter?" },
  { id: "work-7", category: "work", text: "What is a challenge you are working through right now?" },
  { id: "work-8", category: "work", text: "What boundary would help you protect your focus this week?" },
  { id: "relationships-1", category: "relationships", text: "Who did you feel close to today?" },
  { id: "relationships-2", category: "relationships", text: "What conversation stayed with you today?" },
  { id: "relationships-3", category: "relationships", text: "How did you show up for someone you care about?" },
  { id: "relationships-4", category: "relationships", text: "What do you appreciate about a person in your life right now?" },
  { id: "relationships-5", category: "relationships", text: "Where could you be a little more open with someone this week?" },
  { id: "relationships-6", category: "relationships", text: "What relationship feels supportive right now?" },
  { id: "relationships-7", category: "relationships", text: "Who would you like to reach out to soon, and what would you say?" },
  { id: "relationships-8", category: "relationships", text: "What did you learn about yourself from someone else today?" },
  { id: "energy-1", category: "energy", text: "What gave you energy today?" },
  { id: "energy-2", category: "energy", text: "What left you feeling tired today?" },
  { id: "energy-3", category: "energy", text: "When did you feel most awake today?" },
  { id: "energy-4", category: "energy", text: "What small habit helped your energy today?" },
  { id: "energy-5", category: "energy", text: "What would help you rest well tonight?" },
  { id: "energy-6", category: "energy", text: "Where did you spend your energy today, and was it worth it?" },
  { id: "energy-7", category: "energy", text: "What made you feel calm today?" },
  { id: "energy-8", category: "energy", text: "What are you looking forward to that brings you energy?" },
  { id: "tomorrow-1", category: "tomorrow", text: "What is one thing you want to do for yourself tomorrow?" },
  { id: "tomorrow-2", category: "tomorrow", text: "What would make tomorrow feel like a good day?" },
  { id: "tomorrow-3", category: "tomorrow", text: "What can you let go of before you sleep tonight?" },
  { id: "tomorrow-4", category: "tomorrow", text: "What small step will move you closer to a goal tomorrow?" },
  { id: "tomorrow-5", category: "tomorrow", text: "How do you want to feel when you wake up tomorrow?" },
  { id: "tomorrow-6", category: "tomorrow", text: "What is one thing on tomorrow's list that you can prepare for now?" },
  { id: "tomorrow-7", category: "tomorrow", text: "What would you like to say to your future self?" },
  { id: "tomorrow-8", category: "tomorrow", text: "What is one kind thing you can do for tomorrow-you?" },
];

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
  // Phase 0 / Journal Redesign fields — optional so existing callers stay valid.
  bodyPlain?: string | null;
  wordCount?: number;
  feelings?: JournalFeeling[];
  feelingIntensity?: number | null;
  energy?: number | null;
  influences?: JournalInfluence[];
  linkedGoalId?: string | null;
  linkedHabitId?: string | null;
  isStarred?: boolean;
  isOneLine?: boolean;
  isDraft?: boolean;
  unlockAt?: string | null;
  deletedAt?: string | null;
  version?: number;
  /** True while a time-locked letter has not reached its unlockAt instant. */
  isLocked?: boolean;
  /** Short plain-text preview, empty for locked letters. */
  preview?: string;
}

export interface JournalEntryPreview {
  id: string;
  entryDate: string;
  title: string;
  preview: string;
  wordCount: number;
  feelings: JournalFeeling[];
  feelingIntensity: number | null;
  energy: number | null;
  tags: string[];
  isStarred: boolean;
  isOneLine: boolean;
  isDraft: boolean;
  isLocked: boolean;
  unlockAt: string | null;
  updatedAt: string;
  source: JournalSource;
  sourceWeekStart: string | null;
  /** Safe plain/matched search snippet segments (never raw HTML). */
  highlightSegments?: JournalHighlightSegment[];
}

export interface JournalYearSummary {
  year: number;
  totalEntries: number;
  totalWords: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  topFeelings: Array<{ feeling: JournalFeeling; count: number }>;
  averageEnergy: number | null;
  freezesUsedThisMonth: number;
  freezesRemaining: number;
  recentFreezeNotice: string | null;
  days: JournalHeatmapDay[];
  months: JournalMonthSummary[];
  availableYears: number[];
  weeklyMood: JournalWeeklyMoodBar[];
  onThisDay: JournalOnThisDayPreview | null;
}

export interface JournalOnThisDayPreview {
  id: string;
  entryDate: string;
  title: string;
  preview: string;
  wordCount: number;
  feelings: JournalFeeling[];
  energy: number | null;
  tags: string[];
  isLocked: boolean;
  unlockAt: string | null;
}

export interface JournalMonthSummary {
  month: string;
  entries: number;
  words: number;
  activeDays: number;
  topFeeling: JournalFeeling | null;
  averageEnergy: number | null;
  count: number;
  dominantFeeling: JournalFeeling | null;
  topTags: string[];
}

export interface JournalHeatmapDay {
  date: string;
  wordCount: number;
  entryCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  isFrozen?: boolean;
}

export interface JournalWeeklyMoodBar {
  weekStart: string;
  entryCount: number;
  averageEnergy: number | null;
  dominantFeeling: JournalFeeling | null;
  feelings: JournalFeeling[];
  avgEnergy: number | null;
  isMostlyAnxious: boolean;
}

export interface JournalStreakSummary {
  currentStreak: number;
  longestStreak: number;
  freezesUsedThisMonth: number;
  freezesRemaining: number;
  autoFreezeDatesToCreate: string[];
}

export interface JournalHighlightSegment {
  text: string;
  match: boolean;
}

export interface JournalFacets {
  tags: Array<{ tag: string; count: number }>;
  feelings: Array<{ feeling: JournalFeeling; count: number }>;
  influences: Array<{ influence: JournalInfluence; count: number }>;
  years: number[];
}

export type JournalInsightMetadata = Record<string, string | number | boolean | null>;

export interface JournalInsight {
  id: string;
  kind: "habit_mood" | "anxious_time_of_month";
  title: string;
  body: string;
  metadata: JournalInsightMetadata;
}

export interface JournalTodayHabitItem {
  habitId: string;
  name: string;
  status: number;
  occurrence: number;
}

export interface JournalTodayFocusSession {
  id: string;
  label: string | null;
  durationSeconds: number;
  status: string;
  startedAt: string;
}

export interface JournalTodayTaskItem {
  id: string;
  title: string;
  completedAt: string;
}

export interface JournalTodayGoalItem {
  goalId: string;
  title: string;
  value?: number | null;
  note?: string | null;
  recordedOn?: string | null;
  source?: "progress" | "link";
}

export interface JournalTodaySnapshot {
  date: string;
  hasEntry: boolean;
  entryCount: number;
  wordCount: number;
  feelings: JournalFeeling[];
  energy: number | null;
  prompt: JournalPrompt | null;
  currentStreak: number;
  isLocked: boolean;
  habits?: {
    total: number;
    completed: number;
    items: JournalTodayHabitItem[];
  };
  focus?: {
    sessionCount: number;
    totalMinutes: number;
    totalSeconds: number;
    sessions: JournalTodayFocusSession[];
  };
  tasksCompleted?: {
    count: number;
    items: JournalTodayTaskItem[];
  };
  goalsProgressed?: {
    count: number;
    items: JournalTodayGoalItem[];
    linkedGoals?: JournalTodayGoalItem[];
  };
  focusMinutes?: number;
  tasks?: JournalTodayTaskItem[];
  goals?: JournalTodayGoalItem[];
}

export interface JournalSettings {
  userId: string;
  hasPin: boolean;
  pinFailedAttempts: number;
  pinLockedUntil: string | null;
  lockTimeoutMinutes: number;
  blurPreviews: boolean;
  reminderTime: string | null;
  reminderEnabled: boolean;
  timezone: string | null;
  freezesPerMonth: number;
  shareStreakOnly: boolean;
  dismissedInsights: Record<string, number>;
  updatedAt: string;
}

export interface JournalEntryVersion {
  id: string;
  entryId: string;
  userId: string;
  version: number;
  title: string | null;
  body: string;
  savedAt: string;
}

export interface JournalEntryAttachment {
  id: string;
  entryId: string;
  userId: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface JournalEntryDetails {
  entry: JournalEntry;
  versions: JournalEntryVersion[];
  attachments: JournalEntryAttachment[];
}

export interface JournalArchiveFilters {
  month?: string;
  date?: string;
  from?: string;
  to?: string;
  feelings?: JournalFeeling[];
  tags?: string[];
  influences?: JournalInfluence[];
  starred?: boolean;
  includeLocked?: boolean;
  trash?: boolean;
  q?: string;
  limit?: number;
  cursor?: string;
}

export interface JournalArchiveResult {
  items: JournalEntryPreview[];
  nextCursor: string | null;
  /** Published entries only (drafts are counted separately in `draftCount`). */
  totalMatching: number;
  /** Matching drafts under the same filters/search (also present in `items`). */
  draftCount: number;
  facets: JournalFacets;
}

export interface JournalExcludedSealedLetter {
  id: string;
  title: string | null;
  entryDate: string;
  unlockAt: string | null;
}

/** Metadata-only letter row used by the sealed list and due notice (never a body). */
export interface JournalLetterMetadata {
  id: string;
  title: string | null;
  entryDate: string;
  unlockAt: string;
  isDraft: boolean;
}

export interface JournalExportResult {
  content: string;
  filename: string;
  mimeType: string;
  excludedLockedCount: number;
  excludedSealedLetters: JournalExcludedSealedLetter[];
  entryCount: number;
}

export interface JournalPromptList {
  prompts: Array<JournalPrompt & { pinned: boolean }>;
  pinnedPromptIds: string[];
}

export interface JournalLockStatus {
  hasPin: boolean;
  locked: boolean;
  lockTimeoutMinutes: number;
  pinLockedUntil: string | null;
  pinFailedAttempts: number;
  retryAfterSeconds?: number;
}

export interface JournalSettingsPatch {
  lockTimeoutMinutes?: number;
  blurPreviews?: boolean;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
  timezone?: string | null;
  freezesPerMonth?: number;
  shareStreakOnly?: boolean;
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
