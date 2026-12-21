"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  AlertTriangle,
  Bell,
  Bold,
  CalendarDays,
  Check,
  ChevronDown,
  Heart,
  Italic,
  List,
  Lock,
  Mic,
  Pin,
  PinOff,
  Quote,
  Shuffle,
  Sparkles,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  JOURNAL_DEFAULT_PROMPTS,
  JOURNAL_FEELINGS,
  JOURNAL_INFLUENCES,
  JOURNAL_PROMPT_CATEGORIES,
  JOURNAL_TEMPLATES,
  type JournalEntry,
  type JournalFeeling,
  type JournalInfluence,
  type JournalPrompt,
  type JournalPromptCategory,
  type JournalTemplate,
  type JournalTodaySnapshot,
} from "@/domain/journal";
import { countWords } from "@/domain/journal-utils";
import { WorkspaceHttpError, errorMessage } from "@/lib/api";
import {
  useCreateJournalEntry,
  useJournalArchive,
  useJournalPrompts,
  useJournalSettings,
  useJournalTodaySnapshot,
  useTogglePinJournalPrompt,
  useUpdateJournalEntry,
} from "@/lib/hooks/use-journal";
import { useGoals } from "@/lib/hooks/use-goals";
import { useHabits } from "@/lib/hooks/use-workspace";
import { celebrateCompletion } from "@/lib/rewards/celebrate";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

/* -------------------------------------------------------------------------- */
/*                                Date helpers                                */
/* -------------------------------------------------------------------------- */

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Add whole days to a `YYYY-MM-DD` key using UTC arithmetic (no DST drift). */
function shiftDateKey(key: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function isoDatePart(value: string | null | undefined): string {
  if (!value) return "";
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
}

/** Format a `YYYY-MM-DD` key as a short display date such as `12/18/2026`. */
function formatDisplayDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  if (!match) return "";
  return `${match[2]}/${match[3]}/${match[1]}`;
}

function unlockDateToIso(dateKey: string): string {
  // End of the chosen local day so the letter stays locked through that date.
  const [yearRaw, monthRaw, dayRaw] = dateKey.split("-");
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const date = new Date(
    Number.isFinite(year) && year > 0 ? year : new Date().getFullYear(),
    Number.isFinite(month) && month > 0 ? month - 1 : 0,
    Number.isFinite(day) && day > 0 ? day : 1,
    23,
    59,
    0,
    0,
  );
  return date.toISOString();
}

/* -------------------------------------------------------------------------- */
/*                             Composer form model                            */
/* -------------------------------------------------------------------------- */

interface ComposerState {
  entryDate: string;
  title: string;
  body: string;
  feelings: JournalFeeling[];
  feelingIntensity: number | null;
  energy: number | null;
  influences: JournalInfluence[];
  tags: string;
  linkedGoalId: string;
  linkedHabitId: string;
  isOneLine: boolean;
  unlockAt: string;
}

interface ComposerDraft extends ComposerState {
  markJournalDone?: boolean;
}

function feelingsForEntry(entry: JournalEntry | null | undefined): JournalFeeling[] {
  if (!entry) return [];
  const multi = Array.isArray(entry.feelings)
    ? entry.feelings.filter((feeling): feeling is JournalFeeling =>
        (JOURNAL_FEELINGS as readonly string[]).includes(feeling),
      )
    : [];
  if (multi.length > 0) return multi;
  return entry.feeling && (JOURNAL_FEELINGS as readonly string[]).includes(entry.feeling)
    ? [entry.feeling]
    : [];
}

function influencesForEntry(entry: JournalEntry | null | undefined): JournalInfluence[] {
  if (!entry || !Array.isArray(entry.influences)) return [];
  return entry.influences.filter((influence): influence is JournalInfluence =>
    (JOURNAL_INFLUENCES as readonly string[]).includes(influence),
  );
}

function buildBaseline(entry: JournalEntry | null | undefined, fallbackDate: string): ComposerState {
  return {
    entryDate: entry?.entryDate ?? fallbackDate,
    title: entry?.title ?? "",
    body: entry?.body ?? "",
    feelings: feelingsForEntry(entry),
    feelingIntensity: entry?.feelingIntensity ?? null,
    energy: entry?.energy ?? null,
    influences: influencesForEntry(entry),
    tags: entry ? entry.tags.join(", ") : "",
    linkedGoalId: entry?.linkedGoalId ?? "",
    linkedHabitId: entry?.linkedHabitId ?? "",
    isOneLine: entry?.isOneLine ?? false,
    unlockAt: isoDatePart(entry?.unlockAt),
  };
}

function arraysEqual<T>(left: readonly T[], right: readonly T[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

function statesEqual(left: ComposerState, right: ComposerState): boolean {
  return (
    left.entryDate === right.entryDate &&
    left.title === right.title &&
    left.body === right.body &&
    arraysEqual(left.feelings, right.feelings) &&
    left.feelingIntensity === right.feelingIntensity &&
    left.energy === right.energy &&
    arraysEqual(left.influences, right.influences) &&
    left.tags === right.tags &&
    left.linkedGoalId === right.linkedGoalId &&
    left.linkedHabitId === right.linkedHabitId &&
    left.isOneLine === right.isOneLine &&
    left.unlockAt === right.unlockAt
  );
}

function parseTags(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function draftKeyFor(userId: string, entryId: string | null): string {
  return `ethos-journal-draft:${userId}:${entryId ?? "new"}`;
}

function readDraft(key: string, base: ComposerState): ComposerDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    const recordState = (
      record.state && typeof record.state === "object" ? record.state : record
    ) as Record<string, unknown>;
    const feelings = Array.isArray(recordState.feelings)
      ? recordState.feelings.filter((feeling): feeling is JournalFeeling =>
          typeof feeling === "string" && (JOURNAL_FEELINGS as readonly string[]).includes(feeling),
        )
      : base.feelings;
    const influences = Array.isArray(recordState.influences)
      ? recordState.influences.filter((influence): influence is JournalInfluence =>
          typeof influence === "string" &&
          (JOURNAL_INFLUENCES as readonly string[]).includes(influence),
        )
      : base.influences;
    const toInt = (value: unknown): number | null =>
      typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5
        ? value
        : null;
    const restored: ComposerDraft = {
      entryDate:
        typeof recordState.entryDate === "string" && recordState.entryDate
          ? recordState.entryDate
          : base.entryDate,
      title: typeof recordState.title === "string" ? recordState.title : base.title,
      body: typeof recordState.body === "string" ? recordState.body : base.body,
      feelings,
      feelingIntensity:
        "feelingIntensity" in recordState
          ? toInt(recordState.feelingIntensity)
          : base.feelingIntensity,
      energy: "energy" in recordState ? toInt(recordState.energy) : base.energy,
      influences,
      tags: typeof recordState.tags === "string" ? recordState.tags : base.tags,
      linkedGoalId:
        typeof recordState.linkedGoalId === "string"
          ? recordState.linkedGoalId
          : base.linkedGoalId,
      linkedHabitId:
        typeof recordState.linkedHabitId === "string"
          ? recordState.linkedHabitId
          : base.linkedHabitId,
      isOneLine:
        typeof recordState.isOneLine === "boolean" ? recordState.isOneLine : base.isOneLine,
      unlockAt:
        typeof recordState.unlockAt === "string" ? recordState.unlockAt : base.unlockAt,
    };
    if (typeof record.markJournalDone === "boolean") {
      restored.markJournalDone = record.markJournalDone;
    }
    return restored;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: ComposerDraft): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, JSON.stringify({ state: draft, markJournalDone: draft.markJournalDone }));
    return true;
  } catch {
    return false;
  }
}

function removeDraft(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage unavailable — nothing to clear.
  }
}

interface ConflictState {
  message: string;
  serverEntry: JournalEntry | null;
}

function extractVersionConflict(error: unknown): ConflictState | null {
  if (!(error instanceof WorkspaceHttpError)) return null;
  if (error.status !== 409 && error.code !== "VERSION_CONFLICT") return null;
  const payload =
    error.payload && typeof error.payload === "object"
      ? (error.payload as {
          error?: { message?: string };
          message?: string;
          serverEntry?: unknown;
        })
      : null;
  const serverEntry =
    payload?.serverEntry &&
    typeof payload.serverEntry === "object" &&
    "id" in (payload.serverEntry as Record<string, unknown>)
      ? (payload.serverEntry as JournalEntry)
      : null;
  return {
    message:
      payload?.error?.message ??
      payload?.message ??
      "This entry was changed somewhere else. Choose which version to keep.",
    serverEntry,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Speech recognition                            */
/* -------------------------------------------------------------------------- */

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: { transcript?: string };
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

/* -------------------------------------------------------------------------- */
/*                                  Props                                     */
/* -------------------------------------------------------------------------- */
const subscribeSpeechSupport = () => () => {};



export interface JournalComposerController {
  requestChange: (proceed: () => void) => void;
  isDirty: () => boolean;
  focus: () => void;
  setFocusMode: (enabled: boolean) => void;
  toggleFocusMode: () => void;
  setOneLine: (enabled: boolean) => void;
  setLockEnabled: (enabled: boolean) => void;
  startVoice: () => void;
  appendPrompt: (text: string) => void;
}

export interface JournalComposerProps {
  userId: string;
  entry?: JournalEntry | null;
  /** Defaults to today; used for new entries only. */
  initialDate?: string;
  /** Start a brand-new entry in One-line mode. */
  initialOneLine?: boolean;
  /** Start voice dictation on mount when the browser supports it. */
  initialVoice?: boolean;
  /** Start a brand-new entry locked until tomorrow (letters to future self). */
  initialLock?: boolean;
  onSaved?: (entry: JournalEntry) => void;
  onClose?: () => void;
  /**
   * External leave guard. When provided, the composer calls this with a
   * `proceed` callback instead of showing its built-in confirmation dialog.
   */
  onRequestClose?: (proceed: () => void) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onFocusModeChange?: (enabled: boolean) => void;
  onJournalLocked?: () => void;
  controllerRef?: RefObject<JournalComposerController | null>;
  className?: string;
  /** "sheet" hides card chrome and keeps the footer pinned. */
  variant?: "card" | "sheet";
  closeButtonRef?: RefObject<HTMLButtonElement | null>;
}

export interface JournalComposerSheetProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry?: JournalEntry | null;
  initialDate?: string;
  initialOneLine?: boolean;
  initialVoice?: boolean;
  initialLock?: boolean;
  onSaved?: (entry: JournalEntry) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onJournalLocked?: () => void;
}

const SHEET_STYLE: CSSProperties = {
  top: "auto",
  bottom: 0,
  left: 0,
  right: 0,
  width: "100%",
  maxWidth: "100%",
  maxHeight: "92dvh",
  transform: "none",
  translate: "none",
  display: "flex",
  flexDirection: "column",
  gap: 0,
  padding: 0,
  borderRadius: "1.5rem 1.5rem 0 0",
  borderLeft: "none",
  borderRight: "none",
  borderBottom: "none",
  overflow: "hidden",
};

const CHIP_BASE =
  "inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2B72A] disabled:pointer-events-none disabled:opacity-50";
const CHIP_SELECTED = "border-[#E2B72A] bg-[#FBEFC0] text-[#1C1B18] dark:border-[#F2C744]/60 dark:bg-[#F2C744]/15 dark:text-[#F7E7B0]";
const CHIP_IDLE = "border-border bg-card text-muted-foreground hover:bg-muted/60";
const TOOL_ICON_BUTTON =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/* -------------------------------------------------------------------------- */
/*                                 Composer                                   */
/* -------------------------------------------------------------------------- */

export function JournalComposer(props: JournalComposerProps) {
  const entryId = props.entry?.id ?? null;
  const baseKey = useMemo(
    () =>
      JSON.stringify({
        base: buildBaseline(props.entry, props.initialDate || localDateKey()),
        initialOneLine: props.initialOneLine ?? false,
        initialVoice: props.initialVoice ?? false,
        initialLock: props.initialLock ?? false,
      }),
    [props.entry, props.initialDate, props.initialOneLine, props.initialVoice, props.initialLock],
  );
  return (
    <JournalComposerInner
      key={`${props.userId}:${entryId ?? "new"}:${baseKey}`}
      {...props}
    />
  );
}

function JournalComposerInner({
  userId,
  entry,
  initialDate,
  initialOneLine,
  initialVoice,
  initialLock,
  onSaved,
  onClose,
  onRequestClose,
  onDirtyChange,
  onFocusModeChange,
  onJournalLocked,
  controllerRef,
  className,
  variant = "card",
  closeButtonRef,
}: JournalComposerProps) {
  const fallbackDate = useMemo(() => initialDate || localDateKey(), [initialDate]);
  const entryId = entry?.id ?? null;
  const draftKey = draftKeyFor(userId, entryId);
  const baseFromProps = useMemo(() => {
    const base = buildBaseline(entry, fallbackDate);
    if (!entry) {
      if (initialOneLine) base.isOneLine = true;
      if (initialLock) base.unlockAt = shiftDateKey(localDateKey(), 1);
    }
    return base;
  }, [entry, fallbackDate, initialOneLine, initialLock]);

  const createEntry = useCreateJournalEntry(userId);
  const updateEntry = useUpdateJournalEntry(userId);
  const { habits: allHabits, user: profile } = useHabits(userId);
  const linkedJournalHabitId = profile?.journalHabitId ?? null;

  const [baseline, setBaseline] = useState<ComposerState>(() => baseFromProps);
  const [state, setState] = useState<ComposerState>(() => baseFromProps);
  const [markJournalDone, setMarkJournalDone] = useState(() =>
    Boolean(linkedJournalHabitId),
  );
  const [markDoneBaseline, setMarkDoneBaseline] = useState(() =>
    Boolean(linkedJournalHabitId),
  );
  const [draftSaved, setDraftSaved] = useState(false);
  const [draftOffline, setDraftOffline] = useState(false);
  const [restoreBanner, setRestoreBanner] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [guardOpen, setGuardOpen] = useState(false);
  const [guardError, setGuardError] = useState<string | null>(null);
  const [pendingTemplateId, setPendingTemplateId] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [listening, setListening] = useState(false);
  const speechSupported = useSyncExternalStore(
    subscribeSpeechSupport,
    () => getSpeechRecognitionCtor() !== null,
    () => false,
  );
  const [promptCategory, setPromptCategory] = useState<"all" | JournalPromptCategory>("all");
  const [currentPromptId, setCurrentPromptId] = useState<string | null>(null);

  const goalsQuery = useGoals(userId);
  const promptsQuery = useJournalPrompts(userId);
  const togglePinPrompt = useTogglePinJournalPrompt(userId);
  const snapshotQuery = useJournalTodaySnapshot(userId, state.entryDate);
  const settingsQuery = useJournalSettings(userId);
  const archiveQuery = useJournalArchive(userId, { limit: 1 });

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const inFlightRef = useRef(false);
  const guardProceedRef = useRef<(() => void) | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const todayKey = localDateKey();
  const dirty =
    !statesEqual(state, baseline) || markJournalDone !== markDoneBaseline;
  const dateValid = Boolean(state.entryDate) && state.entryDate <= todayKey;
  const unlockValid =
    state.unlockAt === baseline.unlockAt || (Boolean(state.unlockAt) && state.unlockAt > todayKey);
  const canSave =
    dirty &&
    dateValid &&
    unlockValid &&
    Boolean(state.body.trim()) &&
    !submitting;
  const busy = submitting || createEntry.isPending || updateEntry.isPending;
  const wordCount = useMemo(() => countWords(state.body), [state.body]);

  const activeGoals = useMemo(() => {
    const list = Array.isArray(goalsQuery.data?.goals) ? goalsQuery.data.goals : [];
    return list.filter((goal) => goal.status === "active");
  }, [goalsQuery.data]);
  const activeHabits = useMemo(
    () =>
      [...allHabits]
        .filter((habit) => habit.isActive)
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    [allHabits],
  );

  const promptData = promptsQuery.data;
  const prompts = useMemo<Array<JournalPrompt & { pinned: boolean }>>(() => {
    if (promptData && Array.isArray(promptData.prompts) && promptData.prompts.length > 0) {
      return promptData.prompts;
    }
    return JOURNAL_DEFAULT_PROMPTS.map((prompt) => ({ ...prompt, pinned: false }));
  }, [promptData]);
  const pinnedPromptIds = useMemo(() => {
    if (promptData && Array.isArray(promptData.pinnedPromptIds)) {
      return promptData.pinnedPromptIds;
    }
    return prompts.filter((prompt) => prompt.pinned).map((prompt) => prompt.id);
  }, [promptData, prompts]);
  const visiblePrompts = useMemo(() => {
    const filtered =
      promptCategory === "all"
        ? prompts
        : prompts.filter((prompt) => prompt.category === promptCategory);
    return filtered.length > 0 ? filtered : prompts;
  }, [prompts, promptCategory]);
  const currentPrompt = useMemo(
    () =>
      visiblePrompts.find((prompt) => prompt.id === currentPromptId) ??
      visiblePrompts[0] ??
      null,
    [visiblePrompts, currentPromptId],
  );

  const snapshotRaw = snapshotQuery.data;
  const snapshot =
    snapshotRaw && typeof snapshotRaw === "object" && "date" in snapshotRaw
      ? (snapshotRaw as JournalTodaySnapshot)
      : undefined;
  const todayChips = useMemo(() => {
    const chips: string[] = [];
    if (!snapshot) return chips;
    const feelings = Array.isArray(snapshot.feelings) ? snapshot.feelings : [];
    if (feelings.length > 0) chips.push(`Felt ${feelings.join(", ")}`);
    if (typeof snapshot.energy === "number") chips.push(`Energy ${snapshot.energy}/5`);
    if (snapshot.habits && snapshot.habits.total > 0) {
      chips.push(`Habits ${snapshot.habits.completed}/${snapshot.habits.total}`);
    }
    const focusMinutes = snapshot.focus?.totalMinutes ?? snapshot.focusMinutes;
    if (typeof focusMinutes === "number" && focusMinutes > 0) {
      chips.push(`Focus ${focusMinutes} min`);
    }
    const taskCount = snapshot.tasksCompleted?.count ?? snapshot.tasks?.length ?? 0;
    if (taskCount > 0) chips.push(`${taskCount} ${taskCount === 1 ? "task" : "tasks"} done`);
    const goalCount = snapshot.goalsProgressed?.count ?? snapshot.goals?.length ?? 0;
    if (goalCount > 0) {
      chips.push(`${goalCount} ${goalCount === 1 ? "goal" : "goals"} progressed`);
    }
    if (chips.length === 0 && snapshot.wordCount > 0) {
      chips.push(`Already wrote ${snapshot.wordCount} words`);
    }
    return chips;
  }, [snapshot]);

  const settingsRaw = settingsQuery.data;
  const settings =
    settingsRaw && typeof settingsRaw === "object" && "userId" in settingsRaw
      ? settingsRaw
      : undefined;
  const reminderLabel =
    settings?.reminderEnabled && settings.reminderTime ? settings.reminderTime : null;

  const tagOptions = useMemo(() => {
    const facets = archiveQuery.data?.facets;
    const facetTags = Array.isArray(facets?.tags)
      ? facets.tags.map((item) => item.tag)
      : [];
    const current = parseTags(state.tags);
    return Array.from(new Set([...current, ...facetTags])).filter(Boolean).slice(0, 40);
  }, [archiveQuery.data, state.tags]);

  const statusText = busy
    ? "Saving…"
    : dirty
      ? draftSaved
        ? draftOffline
          ? "Offline: saved on this device"
          : "Draft saved"
        : "Unsaved changes"
      : entryId || savedOnce
        ? "Saved"
        : null;

  // Restore a saved local draft once mounted (after hydration).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const timeout = window.setTimeout(() => {
      const restored = readDraft(draftKey, baseline);
      if (!restored) return;
      const { markJournalDone: restoredMark, ...restoredState } = restored;
      if (statesEqual(restoredState, baseline)) {
        removeDraft(draftKey);
        return;
      }
      setState(restoredState);
      if (typeof restoredMark === "boolean") {
        setMarkJournalDone(restoredMark);
      }
      setRestoreBanner(true);
      setDraftSaved(true);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [draftKey, baseline]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Debounced local draft persistence (no server draft writes).
  useEffect(() => {
    if (!dirty) {
      removeDraft(draftKey);
      return;
    }
    if (typeof window === "undefined") return;
    const timeout = window.setTimeout(() => {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      if (writeDraft(draftKey, { ...state, markJournalDone })) {
        setDraftSaved(true);
        setDraftOffline(offline);
      }
    }, 500);
    return () => window.clearTimeout(timeout);
  }, [dirty, draftKey, state, markJournalDone]);

  // Auto-grow the ruled textarea on desktop unless One-line mode is active.
  useEffect(() => {
    const textarea = bodyRef.current;
    if (!textarea) return;
    if (state.isOneLine) {
      textarea.style.height = "";
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(520, Math.max(180, textarea.scrollHeight))}px`;
  }, [state.body, state.isOneLine]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors on unmount.
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (guardError) keepEditingRef.current?.focus();
  }, [guardError]);


  useEffect(() => {
    onFocusModeChange?.(focusMode);
  }, [focusMode, onFocusModeChange]);

  useEffect(() => {
    if (!focusMode) return;
    const handleKeyDown = (event: WindowEventMap["keydown"]) => {
      if (event.key === "Escape") setFocusMode(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focusMode]);

  function updateState(patch: Partial<ComposerState>) {
    setState((previous) => ({ ...previous, ...patch }));
    setDraftSaved(false);
    setSaveError(null);
  }

  function setBody(nextBody: string) {
    updateState({ body: nextBody.slice(0, 12000) });
  }

  function focusBodyAt(position: number) {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const textarea = bodyRef.current;
      if (!textarea) return;
      textarea.focus();
      const safe = Math.max(0, Math.min(position, textarea.value.length));
      textarea.setSelectionRange(safe, safe);
    });
  }

  function insertPlainLine(text: string) {
    const current = state;
    const textarea = bodyRef.current;
    if (current.isOneLine) {
      const nextBody = current.body.trim() ? `${current.body.trimEnd()} ${text}` : text;
      setBody(nextBody);
      focusBodyAt(nextBody.length);
      return;
    }
    const start =
      textarea && typeof textarea.selectionStart === "number"
        ? textarea.selectionStart
        : current.body.length;
    const end =
      textarea && typeof textarea.selectionEnd === "number"
        ? textarea.selectionEnd
        : start;
    const before = current.body.slice(0, start);
    const after = current.body.slice(end);
    const prefix = before && !before.endsWith("\n") ? "\n" : "";
    const suffix = after && !after.startsWith("\n") ? "\n" : "";
    const insertion = `${prefix}${text}${suffix}`;
    const nextBody = `${before}${insertion}${after}`;
    updateState({ body: nextBody.slice(0, 12000) });
    focusBodyAt(before.length + insertion.length);
  }

  function transformSelection(kind: "bold" | "italic" | "list" | "quote") {
    const textarea = bodyRef.current;
    const current = state;
    const start =
      textarea && typeof textarea.selectionStart === "number"
        ? textarea.selectionStart
        : current.body.length;
    const end =
      textarea && typeof textarea.selectionEnd === "number"
        ? textarea.selectionEnd
        : start;
    const selected = current.body.slice(start, end);
    let replacement = "";
    let caret = start;

    if (kind === "bold") {
      const inner = selected || "bold";
      replacement = `**${inner}**`;
      caret = start + replacement.length - 2;
    } else if (kind === "italic") {
      const inner = selected || "italic";
      replacement = `*${inner}*`;
      caret = start + replacement.length - 1;
    } else if (kind === "list") {
      const lines = selected ? selected.split("\n") : [""];
      replacement = lines.map((line) => `- ${line}`).join("\n");
      if (!selected) replacement = "- ";
      caret = start + replacement.length;
    } else {
      const lines = selected ? selected.split("\n") : [""];
      replacement = lines.map((line) => `> ${line}`).join("\n");
      if (!selected) replacement = "> ";
      caret = start + replacement.length;
    }

    const nextBody = `${current.body.slice(0, start)}${replacement}${current.body.slice(end)}`;
    updateState({ body: nextBody.slice(0, 12000) });
    focusBodyAt(caret);
  }

  function toggleFeeling(feeling: JournalFeeling) {
    const selected = state.feelings.includes(feeling);
    const feelings = selected
      ? state.feelings.filter((item) => item !== feeling)
      : [...state.feelings, feeling];
    updateState({
      feelings,
      feelingIntensity: feelings.length === 0 ? null : state.feelingIntensity,
    });
  }

  function toggleInfluence(influence: JournalInfluence) {
    const selected = state.influences.includes(influence);
    updateState({
      influences: selected
        ? state.influences.filter((item) => item !== influence)
        : [...state.influences, influence],
    });
  }

  function toggleEnergy(value: number) {
    updateState({ energy: state.energy === value ? null : value });
  }

  function applyTemplate(template: JournalTemplate, mode: "replace" | "append") {
    if (mode === "replace") {
      setBody(template.body);
    } else if (template.body.trim()) {
      const current = state.body;
      setBody(current.trim() ? `${current.trimEnd()}\n\n${template.body}` : `${template.body}\n`);
    }
    setPendingTemplateId(null);
  }

  function chooseTemplate(template: JournalTemplate) {
    if (!state.body.trim()) {
      applyTemplate(template, "replace");
      return;
    }
    setPendingTemplateId((current) => (current === template.id ? null : template.id));
  }

  function shufflePrompt() {
    if (visiblePrompts.length <= 1) return;
    const currentId = currentPrompt?.id;
    const candidates = visiblePrompts.filter((prompt) => prompt.id !== currentId);
    if (candidates.length === 0) return;
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    if (next) setCurrentPromptId(next.id);
  }

  function useCurrentPrompt() {
    if (!currentPrompt) return;
    appendPromptText(currentPrompt.text);
  }

  function appendPromptText(text: string) {
    const quoted = text
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    const current = state.body;
    const nextBody = current.trim() ? `${current.trimEnd()}\n\n${quoted}\n\n` : `${quoted}\n\n`;
    setBody(nextBody);
    focusBodyAt(quoted.length + 2);
  }

  function togglePinCurrentPrompt() {
    if (!currentPrompt || togglePinPrompt.isPending) return;
    togglePinPrompt.mutate(currentPrompt.id);
  }

  function stopSpeech() {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop failures.
    }
    recognitionRef.current = null;
    setListening(false);
  }

  function toggleSpeech() {
    if (listening) {
      stopSpeech();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";
      recognition.onresult = (event) => {
        const results = event.results;
        const transcript = Array.from({ length: results.length }, (_, index) => {
          const result = results[index];
          if (!result || result.isFinal === false) return "";
          const text = result[0]?.transcript ?? "";
          return text.trim();
        })
          .filter(Boolean)
          .join(" ");
        if (!transcript) return;
        const textarea = bodyRef.current;
        const currentBody = textarea ? textarea.value : state.body;
        const start =
          textarea && typeof textarea.selectionStart === "number"
            ? textarea.selectionStart
            : currentBody.length;
        const end =
          textarea && typeof textarea.selectionEnd === "number"
            ? textarea.selectionEnd
            : start;
        const before = currentBody.slice(0, start);
        const after = currentBody.slice(end);
        const spacer = before && !/\s$/.test(before) ? " " : "";
        const insertion = `${spacer}${transcript} `;
        const nextBody = `${before}${insertion}${after}`;
        updateState({ body: nextBody.slice(0, 12000) });
        focusBodyAt(before.length + insertion.length);
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setListening(false);
      };
      recognition.onerror = () => {
        recognitionRef.current = null;
        setListening(false);
      };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
    }
  }

  const initialVoiceStartedRef = useRef(false);
  useEffect(() => {
    if (!initialVoice || initialVoiceStartedRef.current || !speechSupported) return;
    initialVoiceStartedRef.current = true;
    toggleSpeech();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start dictation once when opened in voice mode
  }, [initialVoice, speechSupported]);

  function buildPayload(versionOverride?: number): Record<string, unknown> {
    const base = baseline;
    const payload: Record<string, unknown> = {
      entryDate: state.entryDate,
      title: state.title.trim() || null,
      body: state.body.trim(),
      tags: parseTags(state.tags),
    };

    const baselineMulti = (entry?.feelings?.length ?? 0) > 1;
    if (baselineMulti || state.feelings.length > 1) {
      payload.feelings = state.feelings;
    } else {
      payload.feeling = state.feelings[0] ?? null;
    }

    if (state.feelingIntensity !== base.feelingIntensity) {
      payload.feelingIntensity = state.feelingIntensity;
    }
    if (state.energy !== base.energy) {
      payload.energy = state.energy;
    }
    if (!arraysEqual(state.influences, base.influences)) {
      payload.influences = state.influences;
    }
    if (state.linkedGoalId !== base.linkedGoalId) {
      payload.linkedGoalId = state.linkedGoalId || null;
    }
    if (state.linkedHabitId !== base.linkedHabitId) {
      payload.linkedHabitId = state.linkedHabitId || null;
    }
    if (state.isOneLine !== base.isOneLine || (initialOneLine && !entry && state.isOneLine)) {
      payload.isOneLine = state.isOneLine;
    }
    if (state.unlockAt !== base.unlockAt || (initialLock && !entry && state.unlockAt)) {
      payload.unlockAt = state.unlockAt ? unlockDateToIso(state.unlockAt) : null;
    }
    if (entry && entry.version !== undefined) {
      payload.version = versionOverride ?? entry.version;
    } else if (versionOverride !== undefined) {
      payload.version = versionOverride;
    }
    if (linkedJournalHabitId || markJournalDone !== markDoneBaseline) {
      payload.markJournalDone = markJournalDone;
    }
    return payload;
  }

  function clearDraftState() {
    removeDraft(draftKey);
    setDraftSaved(false);
    setRestoreBanner(false);
  }

  function resetToBaseline(base: ComposerState) {
    setState(base);
    clearDraftState();
    setSaveError(null);
    setConflict(null);
    setPendingTemplateId(null);
  }

  async function submit(options?: { versionOverride?: number; fromGuard?: boolean }) {
    if (inFlightRef.current || busy) return false;
    if (!dateValid) {
      setSaveError("Choose today or an earlier date for this entry.");
      return false;
    }
    if (!unlockValid) {
      setSaveError("Choose a future date to lock this letter.");
      return false;
    }
    if (!state.body.trim()) {
      setSaveError("Write something before saving.");
      return false;
    }
    inFlightRef.current = true;
    setSubmitting(true);
    setSaveError(null);
    setGuardError(null);
    setConflict(null);
    const current = state;
    const currentMark = markJournalDone;
    try {
      const payload = buildPayload(options?.versionOverride);
      const result = entryId
        ? await updateEntry.mutateAsync({
            id: entryId,
            ...(payload as Record<string, unknown>),
          } as Parameters<typeof updateEntry.mutateAsync>[0])
        : await createEntry.mutateAsync(
            payload as Parameters<typeof createEntry.mutateAsync>[0],
          );
      const saved = result && result.entry ? result.entry : null;
      const nextBase = saved ? buildBaseline(saved, current.entryDate) : current;
      setBaseline(nextBase);
      setState(nextBase);
      setMarkDoneBaseline(currentMark);
      setSavedOnce(true);
      clearDraftState();
      setGuardOpen(false);
      setPendingTemplateId(null);
      setConflict(null);
      if (linkedJournalHabitId && currentMark) {
        celebrateCompletion({ emoji: "📖", label: "Journal saved — habit checked in" });
      }
      if (saved) onSaved?.(saved);
      return true;
    } catch (error) {
      if (
        error instanceof WorkspaceHttpError &&
        (error.status === 423 || error.code === "JOURNAL_LOCKED")
      ) {
        const message = errorMessage(error);
        setSaveError(message);
        if (options?.fromGuard) setGuardError(message);
        onJournalLocked?.();
        return false;
      }
      const versionConflict = extractVersionConflict(error);
      if (versionConflict) {
        setConflict(versionConflict);
        setGuardError("This entry changed somewhere else.");
        return false;
      }
      const message = errorMessage(error);
      setSaveError(message);
      if (options?.fromGuard) setGuardError(message);
      return false;
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  function keepMine() {
    const serverEntry = conflict?.serverEntry;
    setConflict(null);
    setGuardError(null);
    const version = serverEntry?.version;
    void submit(version !== undefined ? { versionOverride: version } : undefined);
  }

  function useServerVersion() {
    const serverEntry = conflict?.serverEntry;
    setConflict(null);
    setGuardError(null);
    if (!serverEntry) {
      setSaveError("Reload this entry to fetch the latest version.");
      return;
    }
    const base = buildBaseline(serverEntry, state.entryDate);
    setBaseline(base);
    setState(base);
    setMarkDoneBaseline(Boolean(linkedJournalHabitId));
    setMarkJournalDone(Boolean(linkedJournalHabitId));
    setSavedOnce(true);
    clearDraftState();
    onSaved?.(serverEntry);
  }

  function performClose() {
    resetToBaseline(baseline);
    setMarkJournalDone(markDoneBaseline);
    setGuardOpen(false);
    setGuardError(null);
    onClose?.();
  }

  function requestClose() {
    if (busy) return;
    if (!dirty) {
      onClose?.();
      return;
    }
    if (onRequestClose) {
      onRequestClose(() => performClose());
      return;
    }
    guardProceedRef.current = () => onClose?.();
    setGuardError(null);
    setGuardOpen(true);
  }

  function requestChange(proceed: () => void) {
    if (busy) return;
    if (!dirty) {
      proceed();
      return;
    }
    guardProceedRef.current = proceed;
    setGuardError(null);
    setGuardOpen(true);
  }

  function keepEditing() {
    setGuardOpen(false);
    setGuardError(null);
  }

  function discardAndClose() {
    const proceed = guardProceedRef.current;
    guardProceedRef.current = null;
    resetToBaseline(baseline);
    setMarkJournalDone(markDoneBaseline);
    setGuardOpen(false);
    setGuardError(null);
    if (proceed) proceed();
    else onClose?.();
  }

  async function saveFromGuard() {
    const saved = await submit({ fromGuard: true });
    if (!saved) return;
    const proceed = guardProceedRef.current;
    guardProceedRef.current = null;
    setGuardOpen(false);
    if (proceed) proceed();
  }

  function discardRestoredDraft() {
    resetToBaseline(baseline);
    setMarkJournalDone(markDoneBaseline);
    clearDraftState();
  }

  function selectLinkedGoal(value: string) {
    updateState({ linkedGoalId: value });
  }

  function selectLinkedHabit(value: string) {
    updateState({ linkedHabitId: value });
  }

  function toggleLock(enabled: boolean) {
    if (enabled) {
      const next = shiftDateKey(todayKey, 1);
      updateState({ unlockAt: next });
    } else {
      updateState({ unlockAt: "" });
    }
  }

  function toggleTodo(checked: boolean) {
    setMarkJournalDone(checked);
    setDraftSaved(false);
    setSaveError(null);
  }

  function toggleOneLine(checked: boolean) {
    updateState({ isOneLine: checked });
  }

  function handleBodyKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void submit();
      return;
    }
    if (state.isOneLine && event.key === "Enter") {
      event.preventDefault();
    }
  }

  useEffect(() => {
    if (!controllerRef) return;
    const controller: JournalComposerController = {
      requestChange,
      isDirty: () => dirty,
      focus: () => bodyRef.current?.focus(),
      setFocusMode: (enabled) => setFocusMode(enabled),
      toggleFocusMode: () => setFocusMode((value) => !value),
      setOneLine: (enabled) => updateState({ isOneLine: enabled }),
      setLockEnabled: (enabled) => toggleLock(enabled),
      startVoice: () => {
        if (!listening) toggleSpeech();
      },
      appendPrompt: (text) => appendPromptText(text),
    };
    controllerRef.current = controller;
    return () => {
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  });

  const lockEnabled = state.unlockAt !== "";
  const sortedTemplates = JOURNAL_TEMPLATES;
  const templateLabels: Record<string, string> = {
    morning_intention: "Morning intention",
    evening_wind_down: "Evening wind-down",
    weekly_review: "Weekly review",
    something_went_wrong: "Something went wrong",
    blank: "Blank",
  };
  const pendingTemplate = pendingTemplateId
    ? sortedTemplates.find((template) => template.id === pendingTemplateId) ?? null
    : null;
  const isEdit = Boolean(entryId);

  const fieldId = `${userId}-${entryId ?? "new"}-composer`;
  const titleId = `${fieldId}-title`;
  const dateId = `${fieldId}-date`;
  const bodyId = `${fieldId}-body`;
  const intensityId = `${fieldId}-intensity`;
  const tagsId = `${fieldId}-tags`;
  const listId = `${fieldId}-tag-options`;

  return (
    <div className={cn("min-w-0", className)}>
      <form
        aria-label={isEdit ? "Edit journal entry" : "New journal entry"}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className={cn(
          "flex min-w-0 flex-col gap-4",
          variant === "card" &&
            "rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-6",
        )}
      >
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              {isEdit ? "Edit entry" : "New entry"}
            </p>
            <span className="inline-flex items-center gap-1 rounded-full border border-border/70 px-2 py-0.5 text-[0.625rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              <Lock className="size-3" aria-hidden="true" />
              Private
            </span>
          </div>
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <p
              role="status"
              aria-live="polite"
              className="text-xs text-muted-foreground"
            >
              {dirty ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="size-1.5 rounded-full bg-[#E2B72A] dark:bg-[#F2C744]"
                    aria-hidden="true"
                  />
                  <span>Draft in progress</span>
                  <span className="sr-only">{` · ${statusText ?? ""}`}</span>
                </span>
              ) : (
                statusText
              )}
            </p>
            {variant === "sheet" || entry || onRequestClose ? (
              <button
                ref={closeButtonRef}
                type="button"
                onClick={requestClose}
                disabled={busy}
                aria-label="Close"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </header>

        {restoreBanner ? (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 px-3 py-2 text-xs text-foreground dark:border-[#F2C744]/30 dark:bg-[#F2C744]/10">
            <span className="min-w-0 flex-1">Draft restored from this device.</span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={discardRestoredDraft}
                className="min-h-11 rounded-full px-3 text-xs font-semibold text-[var(--label-accent)] underline underline-offset-4"
              >
                Discard draft
              </button>
              <button
                type="button"
                aria-label="Dismiss restored draft notice"
                onClick={() => setRestoreBanner(false)}
                className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid min-w-0 gap-2">
          <div className="min-w-0">
            <Label htmlFor={titleId} className="sr-only">
              Entry title
            </Label>
            <Input
              id={titleId}
              value={state.title}
              onChange={(event) => updateState({ title: event.target.value.slice(0, 120) })}
              readOnly={busy}
              placeholder="Give today a title... (optional)"
              maxLength={120}
              className="h-auto min-h-12 min-w-0 border-0 bg-transparent px-0 font-serif text-2xl font-medium tracking-tight shadow-none focus-visible:ring-0 sm:text-[1.9rem]"
            />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="relative inline-flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 text-sm text-foreground transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
              <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Label htmlFor={dateId} className="sr-only">
                Date
              </Label>
              <span className="tabular-nums">
                {formatDisplayDate(state.entryDate) || "Choose date"}
              </span>
              <Input
                id={dateId}
                type="date"
                value={state.entryDate}
                max={todayKey}
                readOnly={busy}
                onChange={(event) => updateState({ entryDate: event.target.value })}
                className="absolute inset-0 h-full w-full cursor-pointer border-0 p-0 opacity-0"
              />
            </div>
            {!dateValid ? (
              <p className="text-xs text-destructive">Choose today or an earlier date.</p>
            ) : null}
          </div>
        </div>

        {!focusMode ? (
          <details className="group min-w-0">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-border/70 bg-muted/20 px-3 text-sm text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              <Heart className="size-4 shrink-0 text-[#C88224] dark:text-[#F2C744]" aria-hidden="true" />
              <span className="min-w-0 flex-1 font-medium">Add mood &amp; energy</span>
              <span className="rounded-full border border-border/70 px-2 py-0.5 text-[0.625rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                Optional
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="grid min-w-0 gap-3 pt-3">
              <div role="group" aria-label="Feelings" className="flex min-w-0 flex-wrap gap-2">
                {JOURNAL_FEELINGS.map((feeling) => {
                  const selected = state.feelings.includes(feeling);
                  return (
                    <button
                      key={feeling}
                      type="button"
                      aria-pressed={selected}
                      disabled={busy}
                      onClick={() => toggleFeeling(feeling)}
                      className={cn(
                        CHIP_BASE,
                        "capitalize",
                        selected ? CHIP_SELECTED : CHIP_IDLE,
                      )}
                    >
                      {feeling}
                    </button>
                  );
                })}
              </div>

              {state.feelings.length > 0 ? (
                <div className="grid min-w-0 gap-1">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <Label htmlFor={intensityId} className="text-xs">
                      Feeling intensity
                    </Label>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {state.feelingIntensity ?? 3} / 5
                    </span>
                  </div>
                  <input
                    id={intensityId}
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={state.feelingIntensity ?? 3}
                    disabled={busy}
                    onChange={(event) =>
                      updateState({ feelingIntensity: Number(event.target.value) })
                    }
                    className="h-11 w-full min-w-0 accent-[#77974A]"
                  />
                </div>
              ) : null}

              <div className="grid min-w-0 gap-1.5">
                <span className="text-xs font-medium">Energy</span>
                <div role="group" aria-label="Energy" className="flex min-w-0 flex-wrap gap-2">
                  {[1, 2, 3, 4, 5].map((value) => {
                    const selected = state.energy === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Energy ${value}`}
                        disabled={busy}
                        onClick={() => toggleEnergy(value)}
                        className={cn(
                          CHIP_BASE,
                          "size-11 px-0",
                          selected ? CHIP_SELECTED : CHIP_IDLE,
                        )}
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </details>
        ) : null}

        <div
          role="toolbar"
          aria-label="Formatting"
          className="flex min-w-0 flex-wrap items-center justify-between gap-2"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <button
              type="button"
              aria-label="Bold"
              disabled={busy}
              onClick={() => transformSelection("bold")}
              className={TOOL_ICON_BUTTON}
            >
              <Bold className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Italic"
              disabled={busy}
              onClick={() => transformSelection("italic")}
              className={TOOL_ICON_BUTTON}
            >
              <Italic className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Bulleted list"
              disabled={busy}
              onClick={() => transformSelection("list")}
              className={TOOL_ICON_BUTTON}
            >
              <List className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Quote"
              disabled={busy}
              onClick={() => transformSelection("quote")}
              className={TOOL_ICON_BUTTON}
            >
              <Quote className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <button
              type="button"
              aria-label="Focus mode"
              aria-pressed={focusMode}
              disabled={busy}
              onClick={() => setFocusMode((value) => !value)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-50",
                focusMode
                  ? "border-[#F2C744]/50 bg-[#F2C744]/15 text-[#7A5C0E] dark:text-[#F2C744]"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              Focus
            </button>
            {speechSupported ? (
              <button
                type="button"
                aria-label={listening ? "Stop voice dictation" : "Voice dictation"}
                aria-pressed={listening}
                disabled={busy}
                onClick={toggleSpeech}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-50",
                  listening
                    ? "border-[#F2C744]/50 bg-[#F2C744]/15 text-[#7A5C0E] dark:text-[#F2C744]"
                    : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Mic className="size-3.5" aria-hidden="true" />
                {listening ? "Stop" : "Dictate"}
              </button>
            ) : null}
          </div>
        </div>

        <div className="min-w-0">
          <p className="mb-2 text-[0.6875rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            Your reflection
          </p>
          <Label htmlFor={bodyId} className="sr-only">
            Journal entry
          </Label>
          <textarea
            ref={bodyRef}
            id={bodyId}
            value={state.body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={handleBodyKeyDown}
            readOnly={busy}
            placeholder={
              state.isOneLine
                ? "One line for today…"
                : "Start writing... What felt meaningful today? What did you learn about yourself?"
            }
            maxLength={12000}
            rows={state.isOneLine ? 1 : undefined}
            className={cn(
              "w-full min-w-0 resize-none rounded-xl border border-border/70 bg-[var(--field)] px-3.5 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
              state.isOneLine ? "min-h-11" : "min-h-[220px]",
              !state.isOneLine && styles.journalBody,
            )}
          />
        </div>

        {saveError ? (
          <p role="alert" className="text-sm text-destructive">
            {saveError}
          </p>
        ) : null}

        {conflict ? (
          <section
            role="alert"
            className="min-w-0 space-y-2 rounded-xl border border-[#E2B72A] bg-[#FBEFC0]/70 p-3 text-sm dark:border-[#F2C744]/50 dark:bg-[#F2C744]/10"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#C88224]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold">Version conflict</p>
                <p className="text-xs text-muted-foreground">{conflict.message}</p>
                {conflict.serverEntry ? (
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    Server version:{" "}
                    {conflict.serverEntry.title ||
                      conflict.serverEntry.body.replace(/\s+/g, " ").slice(0, 80) ||
                      "Empty entry"}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={keepMine}
                className="min-h-11 rounded-full bg-[#F2C744] px-4 text-xs font-semibold text-[#1C1B18] disabled:opacity-50"
              >
                Keep mine
              </button>
              <button
                type="button"
                disabled={busy || !conflict.serverEntry}
                onClick={useServerVersion}
                className={cn(CHIP_BASE, CHIP_IDLE)}
              >
                Use server version
              </button>
            </div>
          </section>
        ) : null}

        <div
          className={cn(
            "flex min-w-0 flex-col gap-2 border-t border-border/70 pt-3",
            variant === "sheet"
              ? "sticky bottom-0 z-10 -mx-4 mt-1 bg-card px-4 sm:flex-row sm:items-center sm:justify-between"
              : "sm:flex-row sm:items-center sm:justify-between",
          )}
          style={
            variant === "sheet"
              ? { paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }
              : undefined
          }
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="tabular-nums">{wordCount} words</span>
            <span>Private draft</span>
            <span className="inline-flex items-center rounded-md border border-border/70 px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-[0.14em] uppercase">
              Preview only
            </span>
            {reminderLabel ? (
              <span className="inline-flex items-center gap-1">
                <Bell className="size-3.5" aria-hidden="true" />
                Reminder · {reminderLabel}
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center justify-end gap-2">
            <button
              type="submit"
              disabled={!canSave}
              className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#F2C744] px-5 text-sm font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] disabled:opacity-50 sm:flex-none"
            >
              {busy ? "Saving…" : isEdit ? "Save changes" : "Save entry"}
              {!busy ? <Check className="size-4" aria-hidden="true" /> : null}
            </button>
          </div>
        </div>

        {!focusMode ? (
          <div className="grid min-w-0 gap-2">
            <Label
              htmlFor={tagsId}
              className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase"
            >
              Tags (comma separated)
            </Label>
            <Input
              id={tagsId}
              value={state.tags}
              list={listId}
              readOnly={busy}
              onChange={(event) => updateState({ tags: event.target.value })}
              placeholder="reflection, work"
              className="min-h-11 min-w-0 text-base"
            />
            <datalist id={listId}>
              {tagOptions.map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            {parseTags(state.tags).length > 0 ? (
              <div className="flex min-w-0 flex-wrap gap-2">
                {parseTags(state.tags).map((tag, index) => (
                  <span
                    key={`${tag}-${index}`}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-muted/40 pr-0 pl-3 text-xs"
                  >
                    #{tag}
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      disabled={busy}
                      onClick={() => {
                        const next = parseTags(state.tags);
                        next.splice(index, 1);
                        updateState({ tags: next.join(", ") });
                      }}
                      className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {!focusMode ? (
          <details className="group min-w-0 rounded-xl border border-border/70 bg-muted/20">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1">Entry settings</span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="grid min-w-0 gap-4 border-t border-border/70 px-3 py-3">
              {todayChips.length > 0 ? (
                <section
                  aria-label="Today so far"
                  className="min-w-0 rounded-xl border border-border/70 bg-muted/30 p-3"
                >
                  <p className="mb-2 text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    Today so far
                  </p>
                  <div className="flex min-w-0 flex-wrap gap-2">
                    {todayChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={busy}
                        onClick={() => insertPlainLine(chip)}
                        aria-label={`Insert ${chip}`}
                        className={cn(CHIP_BASE, CHIP_IDLE)}
                      >
                        + {chip}
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              <div className="grid min-w-0 gap-2">
                <div
                  role="group"
                  aria-label="Templates"
                  className="flex min-w-0 gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {sortedTemplates.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      disabled={busy}
                      aria-pressed={pendingTemplateId === template.id}
                      onClick={() => chooseTemplate(template)}
                      className={cn(
                        CHIP_BASE,
                        pendingTemplateId === template.id ? CHIP_SELECTED : CHIP_IDLE,
                      )}
                    >
                      {templateLabels[template.id] ?? template.name}
                    </button>
                  ))}
                </div>
                {pendingTemplate ? (
                  <div
                    role="group"
                    aria-label={`Apply ${templateLabels[pendingTemplate.id] ?? pendingTemplate.name} template`}
                    className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-muted/30 p-2 text-xs"
                  >
                    <span className="min-w-0 flex-1">Replace or append to your current text?</span>
                    <button
                      type="button"
                      onClick={() => applyTemplate(pendingTemplate, "replace")}
                      className="min-h-11 rounded-full border border-border bg-card px-3 font-medium"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      disabled={!pendingTemplate.body.trim()}
                      onClick={() => applyTemplate(pendingTemplate, "append")}
                      className="min-h-11 rounded-full border border-border bg-card px-3 font-medium disabled:opacity-50"
                    >
                      Append
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingTemplateId(null)}
                      className="min-h-11 rounded-full px-3 font-medium text-muted-foreground"
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
              </div>

              {currentPrompt ? (
                <section
                  aria-label="Writing prompt"
                  className="min-w-0 rounded-xl border border-[#EAD9A8] bg-[#FBF3DE]/70 p-3 dark:border-[#F2C744]/25 dark:bg-[#F2C744]/10"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <p className="flex min-w-0 flex-1 items-start gap-2 text-sm text-foreground">
                      <Sparkles className="mt-0.5 size-4 shrink-0 text-[#C88224]" aria-hidden="true" />
                      <span className="min-w-0 flex-1">{currentPrompt.text}</span>
                    </p>
                    <button
                      type="button"
                      aria-label={pinnedPromptIds.includes(currentPrompt.id) ? "Unpin prompt" : "Pin prompt"}
                      aria-pressed={pinnedPromptIds.includes(currentPrompt.id)}
                      disabled={busy || togglePinPrompt.isPending}
                      onClick={togglePinCurrentPrompt}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                      {pinnedPromptIds.includes(currentPrompt.id) ? (
                        <PinOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Pin className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div
                    role="group"
                    aria-label="Prompt categories"
                    className="mt-2 flex min-w-0 gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    <button
                      type="button"
                      aria-pressed={promptCategory === "all"}
                      onClick={() => setPromptCategory("all")}
                      className={cn(CHIP_BASE, promptCategory === "all" ? CHIP_SELECTED : CHIP_IDLE)}
                    >
                      All
                    </button>
                    {JOURNAL_PROMPT_CATEGORIES.map((category) => (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={promptCategory === category}
                        onClick={() => setPromptCategory(category)}
                        className={cn(
                          CHIP_BASE,
                          "capitalize",
                          promptCategory === category ? CHIP_SELECTED : CHIP_IDLE,
                        )}
                      >
                        {category}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex min-w-0 flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={useCurrentPrompt}
                      className="min-h-11 rounded-full bg-[#F2C744] px-4 text-xs font-semibold text-[#1C1B18] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] disabled:opacity-50"
                    >
                      Use prompt
                    </button>
                    <button
                      type="button"
                      disabled={busy || visiblePrompts.length <= 1}
                      onClick={shufflePrompt}
                      className={cn(CHIP_BASE, CHIP_IDLE)}
                    >
                      <Shuffle className="mr-1 size-3.5" aria-hidden="true" />
                      Shuffle
                    </button>
                  </div>
                </section>
              ) : null}

              <div className="grid min-w-0 gap-2">
                <p className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  What influenced this
                </p>
                <div role="group" aria-label="Influences" className="flex min-w-0 flex-wrap gap-2">
                  {JOURNAL_INFLUENCES.map((influence) => {
                    const selected = state.influences.includes(influence);
                    return (
                      <button
                        key={influence}
                        type="button"
                        aria-pressed={selected}
                        disabled={busy}
                        onClick={() => toggleInfluence(influence)}
                        className={cn(
                          CHIP_BASE,
                          "capitalize",
                          selected ? CHIP_SELECTED : CHIP_IDLE,
                        )}
                      >
                        {influence}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor={`${fieldId}-goal`} className="text-xs">
                    Linked goal
                  </Label>
                  <select
                    id={`${fieldId}-goal`}
                    value={state.linkedGoalId}
                    disabled={busy}
                    onChange={(event) => selectLinkedGoal(event.target.value)}
                    className="h-11 w-full min-w-0 rounded-xl border border-border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
                  >
                    <option value="">No goal</option>
                    {activeGoals.map((goal) => (
                      <option key={goal.id} value={goal.id}>
                        {goal.title}
                      </option>
                    ))}
                    {state.linkedGoalId &&
                    !activeGoals.some((goal) => goal.id === state.linkedGoalId) ? (
                      <option value={state.linkedGoalId}>Linked goal</option>
                    ) : null}
                  </select>
                </div>
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor={`${fieldId}-habit`} className="text-xs">
                    Linked habit
                  </Label>
                  <select
                    id={`${fieldId}-habit`}
                    value={state.linkedHabitId}
                    disabled={busy}
                    onChange={(event) => selectLinkedHabit(event.target.value)}
                    className="h-11 w-full min-w-0 rounded-xl border border-border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
                  >
                    <option value="">No habit</option>
                    {activeHabits.map((habit) => (
                      <option key={habit.id} value={habit.id}>
                        {habit.name}
                      </option>
                    ))}
                    {state.linkedHabitId &&
                    !activeHabits.some((habit) => habit.id === state.linkedHabitId) ? (
                      <option value={state.linkedHabitId}>Linked habit</option>
                    ) : null}
                  </select>
                </div>
              </div>

              <div className="grid min-w-0 gap-2">
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor={`${fieldId}-lock`} className="text-sm font-medium">
                      Lock until a date
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Hidden from previews until it unlocks
                    </p>
                  </div>
                  <Switch
                    id={`${fieldId}-lock`}
                    checked={lockEnabled}
                    disabled={busy}
                    onCheckedChange={toggleLock}
                  />
                </div>
                {lockEnabled ? (
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor={`${fieldId}-unlock`} className="text-xs">
                      Unlock date
                    </Label>
                    <Input
                      id={`${fieldId}-unlock`}
                      type="date"
                      min={shiftDateKey(todayKey, 1)}
                      value={state.unlockAt}
                      disabled={busy}
                      onChange={(event) => updateState({ unlockAt: event.target.value })}
                      className="min-h-11 min-w-0"
                    />
                    {!unlockValid ? (
                      <p className="text-xs text-destructive">Choose a future date to lock this letter.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="grid min-w-0 gap-2">
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor={`${fieldId}-oneline`} className="text-sm font-medium">
                      One-line mode
                    </Label>
                    <p className="text-xs text-muted-foreground">Counts for the streak on hard days</p>
                  </div>
                  <Switch
                    id={`${fieldId}-oneline`}
                    checked={state.isOneLine}
                    disabled={busy}
                    onCheckedChange={toggleOneLine}
                  />
                </div>
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor={`${fieldId}-markdone`} className="text-sm font-medium">
                      Mark Journal done
                    </Label>
                    <p className="text-xs text-muted-foreground">Counts for that entry&apos;s date</p>
                  </div>
                  <Switch
                    id={`${fieldId}-markdone`}
                    checked={markJournalDone}
                    disabled={busy}
                    onCheckedChange={toggleTodo}
                  />
                </div>
              </div>
            </div>
          </details>
        ) : null}
      </form>

      <Dialog
        open={guardOpen}
        onOpenChange={(open) => {
          if (!open) keepEditing();
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Unsaved journal changes</DialogTitle>
            <DialogDescription>
              Save your changes before closing, discard them, or keep writing.
            </DialogDescription>
          </DialogHeader>
          {guardError ? (
            <p role="alert" className="text-sm text-destructive">
              {guardError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              ref={keepEditingRef}
              type="button"
              onClick={keepEditing}
              className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Keep editing
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={discardAndClose}
              className="min-h-11 rounded-xl border border-destructive/40 bg-destructive/10 px-4 text-sm font-medium text-destructive disabled:opacity-50"
            >
              Discard
            </button>
            <button
              type="button"
              disabled={!canSave || busy}
              onClick={() => void saveFromGuard()}
              className="min-h-11 rounded-xl bg-[#F2C744] px-4 text-sm font-semibold text-[#1C1B18] disabled:opacity-50"
            >
              Save
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function JournalComposerSheet({
  userId,
  open,
  onOpenChange,
  entry,
  initialDate,
  initialOneLine,
  initialVoice,
  initialLock,
  onSaved,
  onDirtyChange,
  onJournalLocked,
}: JournalComposerSheetProps) {
  const [dirty, setDirty] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const isEdit = Boolean(entry?.id);

  function handleDirtyChange(next: boolean) {
    setDirty(next);
    onDirtyChange?.(next);
  }

  function handleOpenChange(next: boolean) {
    if (!next && dirty) {
      closeRef.current?.click();
      return;
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="fixed z-50 bg-card text-sm/relaxed text-card-foreground shadow-2xl"
        style={SHEET_STYLE}
        onEscapeKeyDown={(event) => {
          if (!dirty) return;
          event.preventDefault();
          closeRef.current?.click();
        }}
        onPointerDownOutside={(event) => {
          if (!dirty) return;
          event.preventDefault();
          closeRef.current?.click();
        }}
      >
        <DialogTitle className="sr-only">{isEdit ? "Edit entry" : "New entry"}</DialogTitle>
        <DialogDescription className="sr-only">
          {isEdit ? "Edit your journal entry." : "Write a new journal entry."}
        </DialogDescription>
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-border" aria-hidden="true" />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1">
          <JournalComposer
            userId={userId}
            entry={entry}
            initialDate={initialDate}
            initialOneLine={initialOneLine}
            initialVoice={initialVoice}
            initialLock={initialLock}
            onSaved={onSaved}
            onDirtyChange={handleDirtyChange}
            onJournalLocked={onJournalLocked}
            onClose={() => onOpenChange(false)}
            variant="sheet"
            closeButtonRef={closeRef}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}



