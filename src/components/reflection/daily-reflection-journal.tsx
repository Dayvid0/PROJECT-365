"use client";

import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { BookOpen, ChevronRight, Lock, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useDailyReflection, useDailyReflections, useUpsertDailyReflection } from "@/lib/hooks/use-daily-reflection";
import {
  DAILY_REFLECTION_PROMPTS,
  hasReflectionContent,
  parseReflectionAnswers,
  reflectionSummary,
  serializeReflectionAnswers,
  type DailyReflectionAnswers,
} from "@/lib/reflection";
import { cn } from "@/lib/utils";
import styles from "./daily-reflection-journal.module.css";

type DayContext = {
  completed: number;
  scheduled: number;
  conquestWon?: number;
  conquestTotal?: number;
};

export function DailyReflectionJournal({
  date,
  context,
}: {
  date: string;
  context?: DayContext;
}) {
  const userId = useWorkspaceUserId();
  const [selectedDate, setSelectedDate] = useState(date);
  const [showHistory, setShowHistory] = useState(false);

  const reflectionQuery = useDailyReflection(userId, selectedDate);
  const historyQuery = useDailyReflections(userId, 30);

  const loaded = reflectionQuery.data?.reflection ?? null;
  const parsed = useMemo(() => parseReflectionAnswers(loaded?.note), [loaded?.note]);
  const hasSaved = hasReflectionContent(loaded?.note);
  const summary = reflectionSummary(loaded?.note);
  const isToday = selectedDate === date;
  const history = (historyQuery.data?.reflections ?? []).filter((r) => hasReflectionContent(r.note) || r.phase === "saved");

  return (
    <Card className={styles.card}>
      <CardContent className={styles.content}>
        <div className={styles.head}>
          <div className={styles.headCopy}>
            <div className={styles.kicker}>
              <PenLine className="size-3" aria-hidden="true" />
              Daily reflection
            </div>
            <h2 className={styles.title}>Check in with your day</h2>
            <p className={styles.meta}>
              <Lock className={styles.inlineIcon} aria-hidden="true" />
              Private to you. Saved only to your account when you&apos;re signed in.
            </p>
          </div>
          <div className={styles.headActions}>
            <label className={styles.dateLabel}>
              <span>Date</span>
              <input
                type="date"
                className={styles.dateInput}
                value={selectedDate}
                max={date}
                onChange={(e) => setSelectedDate(e.target.value || date)}
              />
            </label>
          </div>
        </div>

        {context && isToday ? (
          <div className={styles.context} aria-label="Day context (read only)">
            <span className={styles.contextLabel}>Today so far (read-only)</span>
            <span className={styles.contextValue}>
              {context.completed}/{context.scheduled} scheduled opportunities complete
              {typeof context.conquestWon === "number" && typeof context.conquestTotal === "number"
                ? ` · ${context.conquestWon}/${context.conquestTotal} conquest wins`
                : ""}
            </span>
          </div>
        ) : null}

        {reflectionQuery.isLoading ? (
          <p className={styles.state} role="status">Loading reflection…</p>
        ) : reflectionQuery.isError ? (
          <div className={styles.state} role="status">
            <p>Couldn&apos;t load this reflection.</p>
            <Button size="sm" variant="outline" onClick={() => void reflectionQuery.refetch()}>Try again</Button>
          </div>
        ) : (
          <ReflectionEditor
            key={`${selectedDate}:${loaded?.updatedAt ?? "new"}`}
            userId={userId}
            selectedDate={selectedDate}
            initialAnswers={parsed.answers}
            legacyNote={parsed.legacyNote}
            hasSaved={hasSaved}
            summary={summary}
          />
        )}

        <div className={styles.history}>
          <button
            type="button"
            className={styles.historyToggle}
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
          >
            <span className={styles.historyToggleLeft}>
              <BookOpen className="size-4" aria-hidden="true" />
              History
            </span>
            <ChevronRight className={cn(styles.chevron, showHistory && styles.chevronOpen)} aria-hidden="true" />
          </button>
          {showHistory ? (
            <div className={styles.historyBody}>
              {historyQuery.isLoading ? (
                <p className={styles.state} role="status">Loading history…</p>
              ) : historyQuery.isError ? (
                <p className={styles.state} role="status">Couldn&apos;t load history.</p>
              ) : history.length === 0 ? (
                <p className={styles.state}>No saved reflections yet. Your entries will appear here by date.</p>
              ) : (
                <ul className={styles.historyList}>
                  {history.map((entry) => {
                    const entrySummary = reflectionSummary(entry.note);
                    return (
                      <li key={entry.date}>
                        <button
                          type="button"
                          className={cn(styles.historyItem, entry.date === selectedDate && styles.historyItemActive)}
                          onClick={() => { setSelectedDate(entry.date); }}
                        >
                          <span className={styles.historyDate}>{format(parseISO(`${entry.date}T00:00:00`), "MMM d, yyyy")}</span>
                          <span className={styles.historySummary}>{entrySummary ?? "Saved reflection"}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function ReflectionEditor({
  userId,
  selectedDate,
  initialAnswers,
  legacyNote,
  hasSaved,
  summary,
}: {
  userId: string;
  selectedDate: string;
  initialAnswers: DailyReflectionAnswers;
  legacyNote: string | null;
  hasSaved: boolean;
  summary: string | null;
}) {
  const upsert = useUpsertDailyReflection(userId, selectedDate);
  const [editing, setEditing] = useState(!hasSaved);
  const [draft, setDraft] = useState<DailyReflectionAnswers>(initialAnswers);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");

  const onSave = async () => {
    setStatus("idle");
    try {
      await upsert.mutateAsync({
        date: selectedDate,
        itemId: "daily-reflection-v2",
        phase: "saved",
        note: serializeReflectionAnswers(draft),
      });
      setEditing(false);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  };

  if (editing || !hasSaved) {
    return (
      <div className={styles.form}>
        <p className={styles.formHint}>
          {hasSaved ? "Edit your reflection. " : "Answer any prompts that feel useful. "}
          You don&apos;t need to fill every one.
        </p>
        {legacyNote && !editing ? (
          <div className={styles.legacyNote}>
            <p className={styles.legacyLabel}>Previous note</p>
            <p className={styles.legacyText}>{legacyNote}</p>
          </div>
        ) : null}
        <div className={styles.prompts}>
          {DAILY_REFLECTION_PROMPTS.map((prompt) => (
            <div key={prompt.id} className={styles.field}>
              <Label htmlFor={`reflection-${selectedDate}-${prompt.id}`} className={styles.label}>
                {prompt.label}
              </Label>
              <textarea
                id={`reflection-${selectedDate}-${prompt.id}`}
                className={styles.textarea}
                rows={2}
                maxLength={1500}
                value={draft[prompt.id]}
                onChange={(e) => setDraft((current) => ({ ...current, [prompt.id]: e.target.value }))}
                placeholder="Optional"
              />
            </div>
          ))}
        </div>
        <div className={styles.actions}>
          <Button size="sm" onClick={() => void onSave()} disabled={upsert.isPending}>
            {upsert.isPending ? "Saving…" : "Save reflection"}
          </Button>
          {hasSaved ? (
            <Button size="sm" variant="outline" onClick={() => { setDraft(initialAnswers); setEditing(false); setStatus("idle"); }}>
              Cancel
            </Button>
          ) : null}
          {status === "error" ? <span className={styles.error} role="status">Couldn&apos;t save. Try again.</span> : null}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.saved}>
      <div className={styles.savedHead}>
        <p className={styles.savedLabel}>Saved for {format(parseISO(`${selectedDate}T00:00:00`), "MMMM d, yyyy")}</p>
        {status === "saved" ? <span className={styles.savedBadge} role="status">Saved</span> : null}
      </div>
      {legacyNote ? (
        <p className={styles.savedText}>{legacyNote}</p>
      ) : (
        <div className={styles.answers}>
          {DAILY_REFLECTION_PROMPTS.map((prompt) => {
            const value = initialAnswers[prompt.id].trim();
            if (!value) return null;
            return (
              <div key={prompt.id} className={styles.answer}>
                <p className={styles.answerLabel}>{prompt.label}</p>
                <p className={styles.answerText}>{value}</p>
              </div>
            );
          })}
          {!summary ? <p className={styles.state}>No answers yet.</p> : null}
        </div>
      )}
      <div className={styles.actions}>
        <Button size="sm" variant="outline" onClick={() => { setDraft(initialAnswers); setEditing(true); setStatus("idle"); }}>
          Edit reflection
        </Button>
      </div>
    </div>
  );
}
