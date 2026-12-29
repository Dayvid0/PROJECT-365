/* -------------------------------------------------------------------------- */
/*                        Future-letter date and time helpers                 */
/* -------------------------------------------------------------------------- */

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Add whole days to a `YYYY-MM-DD` key using UTC arithmetic (no DST drift). */
export function shiftDateKey(key: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days),
  );
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return { year, month, day };
}

/** The device's IANA timezone, used to label every sealed-letter open instant. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Convert a picked `YYYY-MM-DD` date into the absolute UTC instant for
 * 00:00:00 in the device's local timezone at sealing/rescheduling time.
 */
export function unlockDateToIso(dateKey: string): string {
  const parts = parseDateKey(dateKey);
  const year = parts?.year ?? new Date().getFullYear();
  const month = parts?.month ?? 1;
  const day = parts?.day ?? 1;
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  return date.toISOString();
}

/** Format an absolute open instant as date, 24-hour time, and IANA timezone. */
export function formatOpenInstant(unlockAt: string | null): string {
  if (!unlockAt) return "its open date";
  const date = new Date(unlockAt);
  if (Number.isNaN(date.getTime())) return unlockAt;
  const timeZone = deviceTimeZone();
  const datePart = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(date);
  const timePart = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
  return `${datePart} at ${timePart} (${timeZone})`;
}

/** Format a picked open date as the exact instant produced at 00:00 local time. */
export function formatOpenDateKey(dateKey: string): string {
  if (!parseDateKey(dateKey)) return "";
  return formatOpenInstant(unlockDateToIso(dateKey));
}

/** Derive a `YYYY-MM-DD` date input value from an instant in the device timezone. */
export function openDateKeyFromIso(
  unlockAt: string | null,
  timeZone: string = deviceTimeZone(),
): string {
  if (!unlockAt) return "";
  const date = new Date(unlockAt);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  if (!year || !month || !day) return "";
  return `${year}-${month}-${day}`;
}

export function formatEntryDateKey(dateKey: string): string {
  const parts = parseDateKey(dateKey.slice(0, 10));
  if (!parts) return dateKey;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
}

/* -------------------------------------------------------------------------- */
/*                        Local draft + due-notice storage                     */
/* -------------------------------------------------------------------------- */

export function journalDraftKey(userId: string, entryId: string | null): string {
  return `ethos-journal-draft:${userId}:${entryId ?? "new"}`;
}

export function removeJournalDraft(userId: string, entryId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(journalDraftKey(userId, entryId));
  } catch {
    // Storage unavailable — nothing to clear.
  }
}

/** Dismissal is keyed by user + letter + unlock instant so a reschedule re-notifies. */
export function dueLetterDismissalKey(
  userId: string,
  entryId: string,
  unlockAt: string,
): string {
  return `ethos-journal-due-dismissed:${userId}:${entryId}:${unlockAt}`;
}

export function isDueLetterDismissed(
  userId: string,
  entryId: string,
  unlockAt: string,
): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      window.localStorage.getItem(dueLetterDismissalKey(userId, entryId, unlockAt)) === "1"
    );
  } catch {
    return false;
  }
}

export function dismissDueLetter(
  userId: string,
  entryId: string,
  unlockAt: string,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      dueLetterDismissalKey(userId, entryId, unlockAt),
      "1",
    );
  } catch {
    // Storage unavailable — dismissal cannot persist.
  }
}
