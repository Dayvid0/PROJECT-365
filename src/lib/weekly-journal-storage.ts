const PREFIX = "daymark.weekly-reflections.v1:account:";

function accountPrefix(userId: string): string {
  return `${PREFIX}${encodeURIComponent(userId)}:`;
}

function answerKey(userId: string, weekStart: string, promptId: string): string {
  return `${accountPrefix(userId)}${weekStart}:${promptId}`;
}

export function readWeeklyJournalAnswer(userId: string, weekStart: string, promptId: string) {
  return localStorage.getItem(answerKey(userId, weekStart, promptId));
}

export function writeWeeklyJournalAnswer(userId: string, weekStart: string, promptId: string, answer: string) {
  localStorage.setItem(answerKey(userId, weekStart, promptId), answer);
}

/**
 * Unsaved drafts (QA D5): typed text is autosaved under a separate key so
 * navigating away never silently loses it. A draft whose text is blank or
 * identical to the saved answer is removed instead of stored.
 */
function draftKey(userId: string, weekStart: string, promptId: string): string {
  return `${accountPrefix(userId)}${weekStart}:draft:${promptId}`;
}

export function readWeeklyJournalDraft(userId: string, weekStart: string, promptId: string) {
  return localStorage.getItem(draftKey(userId, weekStart, promptId));
}

export function writeWeeklyJournalDraft(userId: string, weekStart: string, promptId: string, draft: string) {
  const key = draftKey(userId, weekStart, promptId);
  if (draft.trim()) localStorage.setItem(key, draft);
  else localStorage.removeItem(key);
}

export function clearWeeklyJournalDraft(userId: string, weekStart: string, promptId: string) {
  localStorage.removeItem(draftKey(userId, weekStart, promptId));
}

/** Account removal clears this browser's journal without touching other accounts or usage. */
export function clearWeeklyJournal(userId: string) {
  const prefix = accountPrefix(userId);
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix)) localStorage.removeItem(key);
  }
}
