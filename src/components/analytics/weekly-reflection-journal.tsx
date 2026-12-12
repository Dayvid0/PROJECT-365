"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type AnimationEvent, type MouseEvent } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Leaf, LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  clearWeeklyJournalDraft,
  readWeeklyJournalAnswer,
  readWeeklyJournalDraft,
  writeWeeklyJournalAnswer,
  writeWeeklyJournalDraft,
} from "@/lib/weekly-journal-storage";
import styles from "./weekly-reflection-journal.module.css";

const PROMPTS = [
  {
    id: "worked",
    theme: "Notice the good",
    question: "What made it easier to show up this week?",
    hint: "Think of a small moment, cue, or choice that helped you keep going.",
  },
  {
    id: "friction",
    theme: "Make room for real life",
    question: "What got in the way?",
    hint: "Notice what made your routine harder without turning it into a judgment about yourself.",
  },
  {
    id: "next-step",
    theme: "Carry something forward",
    question: "What would make next week more doable?",
    hint: "Pick one small change, or name something you want to keep as it is.",
  },
] as const;

type PromptId = (typeof PROMPTS)[number]["id"];
type Answers = Partial<Record<PromptId, string>>;
type Action = "previous" | "next" | "save" | "review";
type Turn = { to: number };
type JournalProps = { userId: string; weekStart: string };

const TURN_MS = 700;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const weekFormat = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
const subscribeNoop = () => () => {};

function loadAnswers({ userId, weekStart }: JournalProps) {
  const answers: Answers = {};
  const drafts: Answers = {};
  try {
    for (const { id } of PROMPTS) {
      const answer = readWeeklyJournalAnswer(userId, weekStart, id);
      if (answer) answers[id] = answer;
      // Autosaved unsaved drafts are restored on return (QA D5); a draft that
      // now matches the saved answer is stale and dropped by the autosave pass.
      const draft = readWeeklyJournalDraft(userId, weekStart, id);
      if (draft && draft !== answer) drafts[id] = draft;
    }
    return { answers, drafts, readFailed: false };
  } catch {
    return { answers, drafts, readFailed: true };
  }
}

export function WeeklyReflectionJournal({ userId, weekStart }: JournalProps) {
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return hydrated ? <JournalPages key={`${userId}:${weekStart}`} userId={userId} weekStart={weekStart} /> : null;
}

function JournalPages({ userId, weekStart }: JournalProps) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useRef<Turn | null>(null);
  const lastTurnAt = useRef(-Infinity);
  const focusNewPage = useRef(false);
  const [page, setPage] = useState(0);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [saved, setSaved] = useState(() => loadAnswers({ userId, weekStart }));
  const [drafts, setDrafts] = useState<Answers>(() => saved.drafts);
  const [saveFailed, setSaveFailed] = useState(false);
  const [draftAutosaveFailed, setDraftAutosaveFailed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const prompt = PROMPTS[page];
  const answer = prompt ? drafts[prompt.id] ?? saved.answers[prompt.id] ?? "" : "";
  const savedAnswer = prompt ? saved.answers[prompt.id] ?? "" : "";
  const savedCount = PROMPTS.filter(({ id }) => saved.answers[id]).length;
  const weekLabel = weekFormat.format(new Date(`${weekStart}T00:00:00Z`));

  const finishTurn = useCallback((completed: Turn) => {
    if (pending.current !== completed) return;
    focusNewPage.current = true;
    setPage(completed.to);
    setTurn(null);
  }, []);

  useEffect(() => {
    if (!turn) return;
    const motion = window.matchMedia(REDUCED_MOTION);
    const onMotionChange = () => { if (motion.matches) finishTurn(turn); };
    motion.addEventListener("change", onMotionChange);
    // Settle the turn even if its CSS animation is interrupted.
    const fallback = window.setTimeout(() => finishTurn(turn), TURN_MS + 80);
    onMotionChange();
    return () => {
      motion.removeEventListener("change", onMotionChange);
      window.clearTimeout(fallback);
    };
  }, [finishTurn, turn]);

  useEffect(() => {
    if (!focusNewPage.current) return;
    focusNewPage.current = false;
    pending.current = null;
    heading.current?.focus();
  }, [page]);

  // Autosave typed drafts (debounced) so leaving the page never loses text
  // (QA D5). Drafts equal to the saved answer are cleared, not stored.
  const flushDrafts = useCallback((nextDrafts: Answers, savedAnswers: Answers) => {
    let failed = false;
    for (const { id } of PROMPTS) {
      const desired = nextDrafts[id] && nextDrafts[id] !== savedAnswers[id] ? (nextDrafts[id] as string) : "";
      try {
        if (readWeeklyJournalDraft(userId, weekStart, id) !== (desired || null)) {
          writeWeeklyJournalDraft(userId, weekStart, id, desired);
        }
      } catch {
        failed = true;
      }
    }
    setDraftAutosaveFailed(failed);
  }, [userId, weekStart]);

  useEffect(() => {
    const timer = window.setTimeout(() => flushDrafts(drafts, saved.answers), 500);
    return () => window.clearTimeout(timer);
  }, [drafts, saved.answers, flushDrafts]);

  const latestRef = useRef({ drafts, answers: saved.answers, flushDrafts });
  useEffect(() => {
    latestRef.current = { drafts, answers: saved.answers, flushDrafts };
  });
  useEffect(() => () => {
    // Flush pending keystrokes synchronously on unmount (navigation away).
    const latest = latestRef.current;
    latest.flushDrafts(latest.drafts, latest.answers);
  }, []);

  function navigate(action: Action, event: MouseEvent<HTMLButtonElement>) {
    if (pending.current || event.detail > 1) return;
    const reduced = window.matchMedia(REDUCED_MOTION).matches;
    const now = performance.now();
    // The instant turn still guards against a second tap landing on the next page.
    if (reduced && now - lastTurnAt.current < 300) return;
    const to = action === "review" ? 0 : page + (action === "previous" ? -1 : 1);
    if (to < 0 || to > PROMPTS.length || to === page) return;

    if (action === "save") {
      const text = answer.trim();
      if (!prompt || !text) return;
      try {
        writeWeeklyJournalAnswer(userId, weekStart, prompt.id, text);
      } catch {
        setSaveFailed(true);
        return;
      }
      try {
        clearWeeklyJournalDraft(userId, weekStart, prompt.id);
      } catch {
        // The autosave pass recomputes drafts against the saved answers and
        // removes the stale key on its next run.
      }
      setSaved((current) => ({ ...current, answers: { ...current.answers, [prompt.id]: text } }));
      setDrafts((current) => ({ ...current, [prompt.id]: text }));
      setAnnouncement(`Reflection ${page + 1} saved on this device.`);
    } else {
      setAnnouncement("");
    }

    setSaveFailed(false);
    lastTurnAt.current = now;
    const next = { to };
    pending.current = next;
    if (reduced) finishTurn(next);
    else setTurn(next);
  }

  function handlePageAnimationEnd(event: AnimationEvent<HTMLElement>) {
    if (turn && event.target === event.currentTarget) finishTurn(turn);
  }

  function sheet(index: number, under = false) {
    const item = PROMPTS[index];
    const sheetId = `${id}-${under ? "under" : "page"}`;
    const turning = under ? null : turn;

    return (
      <article
        key={under ? "under" : index}
        className={cn(styles.paper, under && styles.underleaf)}
        data-turn={turning ? (turning.to > index ? "forward" : "backward") : undefined}
        aria-hidden={under || undefined}
        inert={under || undefined}
        onAnimationEnd={turning ? handlePageAnimationEnd : undefined}
      >
        <div className={styles.folio}>
          <span>Week of {weekLabel}</span>
          <span id={`${sheetId}-number`}>
            {item ? `Page ${String(index + 1).padStart(2, "0")} / 03` : "Closing page"}
          </span>
        </div>
        {item ? (
          <div className={styles.writing}>
            <span className={styles.kicker}>{item.theme}</span>
            <h4 id={`${sheetId}-question`} ref={under ? undefined : heading} tabIndex={under ? undefined : -1} aria-describedby={`${sheetId}-number`}>
              {item.question}
            </h4>
            <p id={`${sheetId}-hint`} className={styles.hint}>{item.hint}</p>
            <label htmlFor={`${sheetId}-answer`}>Your reflection</label>
            <textarea
              id={`${sheetId}-answer`}
              aria-describedby={`${sheetId}-question ${sheetId}-hint`}
              value={drafts[item.id] ?? saved.answers[item.id] ?? ""}
              autoComplete="off"
              spellCheck={false}
              readOnly={under || !!turn}
              onChange={under ? undefined : (event) => {
                const text = event.target.value;
                setDrafts((current) => ({ ...current, [item.id]: text }));
              }}
              placeholder="Start with one honest line…"
              rows={4}
              maxLength={2000}
            />
          </div>
        ) : (
          <div className={styles.completion}>
            <span className={styles.completionMark}><Leaf size={24} aria-hidden="true" /></span>
            <span className={styles.kicker}>Close the week gently</span>
            <h4 ref={under ? undefined : heading} tabIndex={under ? undefined : -1}>A moment well spent.</h4>
            <p>You made time to notice what mattered. Take one small thing with you into next week.</p>
            <p className={styles.savedCount}>{savedCount} of {PROMPTS.length} reflections saved on this device.</p>
          </div>
        )}
      </article>
    );
  }

  return (
    <section className={styles.journal} aria-labelledby={`${id}-title`}>
      <header className={styles.header}>
        <div>
          <span className={styles.kicker}><BookOpen size={14} aria-hidden="true" /> Private field notes</span>
          <h3 id={`${id}-title`}>Weekly reflection journal</h3>
          <p>One question at a time. A few lines are enough, and every prompt is optional.</p>
        </div>
        <div className={styles.progress}>
          <span>{prompt ? `Reflection ${page + 1} of ${PROMPTS.length}` : `All ${PROMPTS.length} prompts visited`}</span>
          <div className={styles.progressTrack} aria-hidden="true">
            {PROMPTS.map(({ id }, index) => (
              <span key={id} data-step={index < page ? "visited" : index === page ? "current" : "ahead"} />
            ))}
          </div>
        </div>
      </header>
      <p className={styles.privacy}>
        <LockKeyhole size={14} aria-hidden="true" />
        <span>Saved reflections stay in this browser on this device. They aren’t synced or included in backups.</span>
      </p>

      <div className={styles.book} aria-busy={!!turn}>
        <div className={styles.stage}>
          {turn && sheet(turn.to, true)}
          {sheet(page)}
        </div>
        <footer className={styles.footer}>
          <button className={styles.button} type="button" disabled={page === 0 || !!turn} onClick={(event) => navigate("previous", event)}>
            <ArrowLeft size={15} aria-hidden="true" /> Previous
          </button>
          {prompt && (
            <span className={styles.saveStatus}>
              {answer !== savedAnswer
                ? draftAutosaveFailed
                  ? "Draft · could not autosave in this browser"
                  : "Draft autosaved on this device · Save & turn to finish"
                : savedAnswer
                  ? "Saved on this device"
                  : "Not saved yet"}
            </span>
          )}
          <div className={styles.actions}>
            {prompt ? (
              <>
                <button className={styles.button} type="button" disabled={!!turn} onClick={(event) => navigate("next", event)}>
                  Next reflection
                </button>
                <button className={cn(styles.button, styles.primary)} type="button" disabled={!!turn || !answer.trim()} onClick={(event) => navigate("save", event)}>
                  Save &amp; turn page <ArrowRight size={15} aria-hidden="true" />
                </button>
              </>
            ) : (
              <button className={cn(styles.button, styles.primary)} type="button" disabled={!!turn} onClick={(event) => navigate("review", event)}>
                <BookOpen size={15} aria-hidden="true" /> Review answers
              </button>
            )}
          </div>
        </footer>
      </div>
      <span className="sr-only" role="status">{announcement}</span>
      {saveFailed ? (
        <p className={styles.storageError} role="alert">Could not save in this browser. Your draft is still here.</p>
      ) : saved.readFailed ? (
        <p className={styles.storageError} role="status">Could not read saved reflections in this browser.</p>
      ) : null}
    </section>
  );
}
