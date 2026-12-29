// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deviceTimeZone,
  dismissDueLetter,
  dueLetterDismissalKey,
  formatEntryDateKey,
  formatOpenDateKey,
  formatOpenInstant,
  isDueLetterDismissed,
  journalDraftKey,
  localDateKey,
  openDateKeyFromIso,
  removeJournalDraft,
  shiftDateKey,
  unlockDateToIso,
} from "./journal-future";

const originalTz = process.env.TZ;

function setTz(timeZone: string) {
  process.env.TZ = timeZone;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
  vi.restoreAllMocks();
});

describe("future-letter open instant conversion", () => {
  it("converts a picked local date to 00:00 in the device timezone (winter)", () => {
    setTz("America/New_York");
    expect(unlockDateToIso("2027-01-15")).toBe("2027-01-15T05:00:00.000Z");

    setTz("Asia/Tokyo");
    expect(unlockDateToIso("2027-01-15")).toBe("2027-01-14T15:00:00.000Z");
  });

  it("respects daylight saving time for the picked local date", () => {
    setTz("America/New_York");
    expect(unlockDateToIso("2027-07-04")).toBe("2027-07-04T04:00:00.000Z");
    expect(unlockDateToIso("2027-01-15")).toBe("2027-01-15T05:00:00.000Z");
  });

  it("formats the open date as 00:00 with the live device timezone", () => {
    setTz("Asia/Tokyo");
    expect(deviceTimeZone()).toBe("Asia/Tokyo");
    expect(formatOpenDateKey("2027-01-15")).toBe(
      "Jan 15, 2027 at 00:00 (Asia/Tokyo)",
    );

    setTz("America/New_York");
    expect(deviceTimeZone()).toBe("America/New_York");
    expect(formatOpenDateKey("2027-01-15")).toBe(
      "Jan 15, 2027 at 00:00 (America/New_York)",
    );
  });

  it("formats a sealed instant with date, time and IANA timezone", () => {
    setTz("UTC");
    expect(formatOpenInstant("2027-01-15T00:00:00.000Z")).toBe(
      "Jan 15, 2027 at 00:00 (UTC)",
    );
    expect(formatOpenInstant(null)).toBe("its open date");
  });

  it("derives a date input key from an instant in a given timezone", () => {
    const instant = "2027-01-14T15:00:00.000Z";
    expect(openDateKeyFromIso(instant, "Asia/Tokyo")).toBe("2027-01-15");
    expect(openDateKeyFromIso(instant, "America/New_York")).toBe("2027-01-14");
    expect(openDateKeyFromIso(null, "UTC")).toBe("");
  });

  it("shifts date keys across month and year boundaries", () => {
    expect(shiftDateKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDateKey("2027-03-01", -1)).toBe("2027-02-28");
    expect(shiftDateKey("bad", 1)).toBe("bad");
  });

  it("formats entry dates and local date keys", () => {
    expect(formatEntryDateKey("2026-12-20")).toBe("Dec 20, 2026");
    expect(localDateKey(new Date(2026, 11, 29, 15, 30))).toBe("2026-12-29");
  });
});

describe("local draft and due-notice storage keys", () => {
  it("purges the exact user+entry draft record", () => {
    expect(journalDraftKey("journal-1", "entry-1")).toBe(
      "ethos-journal-draft:journal-1:entry-1",
    );
    expect(journalDraftKey("journal-1", null)).toBe(
      "ethos-journal-draft:journal-1:new",
    );
    window.localStorage.setItem("ethos-journal-draft:journal-1:new", "draft-a");
    window.localStorage.setItem("ethos-journal-draft:journal-1:entry-1", "draft-b");
    window.localStorage.setItem("ethos-journal-draft:journal-2:new", "draft-c");

    removeJournalDraft("journal-1", null);

    expect(
      window.localStorage.getItem("ethos-journal-draft:journal-1:new"),
    ).toBeNull();
    expect(
      window.localStorage.getItem("ethos-journal-draft:journal-1:entry-1"),
    ).toBe("draft-b");
    expect(
      window.localStorage.getItem("ethos-journal-draft:journal-2:new"),
    ).toBe("draft-c");
  });

  it("persists due-notice dismissal per user + entry + unlock instant", () => {
    const key = dueLetterDismissalKey(
      "journal-1",
      "entry-1",
      "2026-12-29T00:00:00.000Z",
    );
    expect(key).toBe(
      "ethos-journal-due-dismissed:journal-1:entry-1:2026-12-29T00:00:00.000Z",
    );
    expect(
      isDueLetterDismissed("journal-1", "entry-1", "2026-12-29T00:00:00.000Z"),
    ).toBe(false);

    dismissDueLetter("journal-1", "entry-1", "2026-12-29T00:00:00.000Z");

    expect(
      isDueLetterDismissed("journal-1", "entry-1", "2026-12-29T00:00:00.000Z"),
    ).toBe(true);
    // Different user, entry, or unlock instant is not dismissed.
    expect(
      isDueLetterDismissed("journal-2", "entry-1", "2026-12-29T00:00:00.000Z"),
    ).toBe(false);
    expect(
      isDueLetterDismissed("journal-1", "entry-2", "2026-12-29T00:00:00.000Z"),
    ).toBe(false);
    expect(
      isDueLetterDismissed("journal-1", "entry-1", "2027-01-05T00:00:00.000Z"),
    ).toBe(false);
  });
});
