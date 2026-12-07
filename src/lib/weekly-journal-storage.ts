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

/** Account removal clears this browser's journal without touching other accounts or usage. */
export function clearWeeklyJournal(userId: string) {
  const prefix = accountPrefix(userId);
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix)) localStorage.removeItem(key);
  }
}
