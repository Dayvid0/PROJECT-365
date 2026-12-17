import { describe, expect, it } from "vitest";
import {
  buildHighlightSegments,
  computeAnxiousTimeOfMonth,
  computeHabitMoodCorrelation,
  computeJournalStreaks,
  countWords,
  deriveJournalPreview,
  deriveJournalTitle,
  heatmapLevelForWords,
  normalizeJournalTags,
  resolveEntryFeelings,
  sanitizeJournalText,
  stripMarkdownToPlain,
} from "./journal-utils";

function datesBetween(start: string, count: number): string[] {
  const [year, month, day] = start.split("-").map(Number) as [number, number, number];
  const base = Date.UTC(year, month - 1, day);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(base + index * 86_400_000);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(
      date.getUTCDate()
    ).padStart(2, "0")}`;
  });
}

describe("deriveJournalTitle", () => {
  it("uses an explicit trimmed title first", () => {
    expect(deriveJournalTitle("  A quiet morning  ", "Body text here.", "2026-12-14")).toBe(
      "A quiet morning"
    );
  });

  it("uses the first sentence when no title is given", () => {
    expect(
      deriveJournalTitle(null, "Today was quiet, and I felt calm. Then I read a book.", "2026-12-14")
    ).toBe("Today was quiet, and I felt calm.");
  });

  it("truncates a long first sentence at a word boundary with an ellipsis", () => {
    const body =
      "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau. Second sentence.";
    const firstSentence = body.split(".")[0]!;
    const title = deriveJournalTitle(undefined, body, "2026-12-14");
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(61);
    const withoutEllipsis = title.slice(0, -1);
    expect(firstSentence.startsWith(withoutEllipsis)).toBe(true);
    expect(withoutEllipsis.endsWith(" ")).toBe(false);
    expect(firstSentence[withoutEllipsis.length]).toBe(" ");
  });

  it("falls back to the weekday name for an empty body", () => {
    expect(deriveJournalTitle(null, "", "2026-12-14")).toBe("Monday");
    expect(deriveJournalTitle("   ", "   ", "2026-01-03")).toBe("Saturday");
  });

  it("never returns Untitled entry", () => {
    for (const body of ["", "   ", "\n\n"]) {
      const title = deriveJournalTitle(null, body, "2026-12-17");
      expect(title).not.toBe("Untitled entry");
      expect(title).toBe("Thursday");
    }
  });

  it("clips previews without exceeding the requested length", () => {
    const preview = deriveJournalPreview("one two three four five six seven eight nine ten", 20);
    expect(preview.endsWith("…")).toBe(true);
    expect(preview.length).toBeLessThanOrEqual(20);
    expect(deriveJournalPreview("short  text\nhere")).toBe("short text here");
  });
});

describe("normalizeJournalTags", () => {
  it("lowercases, trims, strips leading hashes and dedupes", () => {
    expect(normalizeJournalTags(["#Work", " #work ", "Next", "next", "  #  Ideas "])).toEqual([
      "work",
      "next",
      "ideas",
    ]);
  });

  it("caps each tag at 30 characters and the list at 10 tags", () => {
    const longTag = `#${"a".repeat(35)}`;
    expect(normalizeJournalTags([longTag])).toEqual(["a".repeat(30)]);
    const many = Array.from({ length: 14 }, (_, index) => `tag-${index}`);
    expect(normalizeJournalTags(many)).toHaveLength(10);
    expect(normalizeJournalTags(["", "   ", "#"])).toEqual([]);
  });
});

describe("countWords", () => {
  it("counts English words and ignores punctuation", () => {
    expect(countWords("Hello, world! It's a bright day.")).toBe(6);
    expect(countWords("— ...!")).toBe(0);
  });

  it("counts emoji sequences once", () => {
    expect(countWords("😀 hello 👨‍👩‍👧 👍🏽")).toBe(4);
    expect(countWords("😀😀")).toBe(2);
  });

  it("handles CJK, Arabic and accented text", () => {
    expect(countWords("今天真好")).toBe(4);
    expect(countWords("مرحبا بالعالم")).toBe(2);
    expect(countWords("café crème brûlée")).toBe(3);
  });

  it("counts stripped Markdown content", () => {
    const markdown = "# Title\n\n**Bold** text [link](https://example.test) `code`";
    expect(countWords(stripMarkdownToPlain(markdown))).toBe(5);
  });
});

describe("heatmapLevelForWords", () => {
  it("maps exact boundary values", () => {
    expect(heatmapLevelForWords(0)).toBe(0);
    expect(heatmapLevelForWords(-5)).toBe(0);
    expect(heatmapLevelForWords(1)).toBe(1);
    expect(heatmapLevelForWords(20)).toBe(1);
    expect(heatmapLevelForWords(21)).toBe(2);
    expect(heatmapLevelForWords(80)).toBe(2);
    expect(heatmapLevelForWords(81)).toBe(3);
    expect(heatmapLevelForWords(200)).toBe(3);
    expect(heatmapLevelForWords(201)).toBe(4);
  });
});

describe("stripMarkdownToPlain and sanitizeJournalText", () => {
  it("strips Markdown formatting and dangerous HTML", () => {
    const markdown = [
      "# Heading",
      "",
      "**Bold** and _italic_ with [a link](https://example.test) and ![alt](img.png).",
      "",
      "- item one",
      "- item two",
      "",
      "> quote",
      "",
      "<script>bad()</script>",
    ].join("\n");
    expect(stripMarkdownToPlain(markdown)).toBe(
      [
        "Heading",
        "",
        "Bold and italic with a link and alt.",
        "",
        "item one",
        "item two",
        "",
        "quote",
      ].join("\n")
    );
  });

  it("removes scripts, tags and control chars while preserving emoji and punctuation", () => {
    const raw = "Hello\u0000 <b>world</b> — <script>alert('x')</script>今天 😀!";
    const clean = sanitizeJournalText(raw);
    expect(clean).toBe("Hello world — 今天 😀!");
    expect(clean).not.toContain("<");
    expect(clean).not.toContain("alert");
  });
});

describe("resolveEntryFeelings", () => {
  it("merges multi-feelings with the legacy single feeling in canonical order", () => {
    expect(resolveEntryFeelings(["anxious", "calm", "calm", "bogus"], "grateful")).toEqual([
      "calm",
      "grateful",
      "anxious",
    ]);
    expect(resolveEntryFeelings(undefined, "tired")).toEqual(["tired"]);
    expect(resolveEntryFeelings([], "nope")).toEqual([]);
  });
});

describe("computeJournalStreaks", () => {
  it("counts consecutive days ending today", () => {
    expect(
      computeJournalStreaks({
        entryDates: ["2026-03-10", "2026-03-11", "2026-03-12"],
        habitDates: [],
        frozenDates: [],
        todayLocal: "2026-03-12",
        freezesPerMonth: 2,
      })
    ).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      freezesUsedThisMonth: 0,
      freezesRemaining: 2,
      autoFreezeDatesToCreate: [],
    });
  });

  it("keeps the streak alive with morning grace when today has no entry", () => {
    const result = computeJournalStreaks({
      entryDates: ["2026-03-10", "2026-03-11"],
      habitDates: [],
      frozenDates: [],
      todayLocal: "2026-03-12",
      freezesPerMonth: 2,
    });
    expect(result.currentStreak).toBe(2);
    expect(result.longestStreak).toBe(2);
    expect(result.autoFreezeDatesToCreate).toEqual([]);
  });

  it("includes habit check-in dates as activity", () => {
    const result = computeJournalStreaks({
      entryDates: ["2026-03-10"],
      habitDates: ["2026-03-09"],
      frozenDates: [],
      todayLocal: "2026-03-10",
      freezesPerMonth: 2,
    });
    expect(result.currentStreak).toBe(2);
    expect(result.longestStreak).toBe(2);
  });

  it("fills a gap when a backdated entry is added", () => {
    const before = computeJournalStreaks({
      entryDates: ["2026-03-08", "2026-03-10"],
      habitDates: [],
      frozenDates: [],
      todayLocal: "2026-03-10",
      freezesPerMonth: 0,
    });
    expect(before.currentStreak).toBe(1);
    expect(before.longestStreak).toBe(1);

    const after = computeJournalStreaks({
      entryDates: ["2026-03-08", "2026-03-09", "2026-03-10"],
      habitDates: [],
      frozenDates: [],
      todayLocal: "2026-03-10",
      freezesPerMonth: 0,
    });
    expect(after.currentStreak).toBe(3);
    expect(after.longestStreak).toBe(3);
  });

  it("handles March and November DST boundary dates as calendar days", () => {
    expect(
      computeJournalStreaks({
        entryDates: ["2026-03-07", "2026-03-08", "2026-03-09"],
        habitDates: [],
        frozenDates: [],
        todayLocal: "2026-03-09",
        freezesPerMonth: 0,
      })
    ).toMatchObject({ currentStreak: 3, longestStreak: 3 });

    expect(
      computeJournalStreaks({
        entryDates: ["2026-10-31", "2026-11-01", "2026-11-02"],
        habitDates: [],
        frozenDates: [],
        todayLocal: "2026-11-02",
        freezesPerMonth: 0,
      })
    ).toMatchObject({ currentStreak: 3, longestStreak: 3 });
  });

  it("lets explicit freezes protect a missed day", () => {
    const result = computeJournalStreaks({
      entryDates: ["2026-03-08", "2026-03-10"],
      habitDates: [],
      frozenDates: ["2026-03-09"],
      todayLocal: "2026-03-10",
      freezesPerMonth: 2,
    });
    expect(result).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      freezesUsedThisMonth: 1,
      freezesRemaining: 1,
      autoFreezeDatesToCreate: [],
    });
  });

  it("auto-freezes missed gap days up to the remaining monthly allowance", () => {
    const result = computeJournalStreaks({
      entryDates: ["2026-03-08", "2026-03-12"],
      habitDates: [],
      frozenDates: [],
      todayLocal: "2026-03-12",
      freezesPerMonth: 2,
    });
    expect(result).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      freezesUsedThisMonth: 2,
      freezesRemaining: 0,
      autoFreezeDatesToCreate: ["2026-03-10", "2026-03-11"],
    });
  });

  it("resets the monthly freeze allowance per calendar month", () => {
    const result = computeJournalStreaks({
      entryDates: ["2026-03-30", "2026-04-02"],
      habitDates: [],
      frozenDates: [],
      todayLocal: "2026-04-02",
      freezesPerMonth: 1,
    });
    expect(result).toEqual({
      currentStreak: 4,
      longestStreak: 4,
      freezesUsedThisMonth: 1,
      freezesRemaining: 0,
      autoFreezeDatesToCreate: ["2026-03-31", "2026-04-01"],
    });
  });

  it("never refunds a freeze retroactively when an entry fills the frozen day", () => {
    const result = computeJournalStreaks({
      entryDates: ["2026-03-08", "2026-03-09", "2026-03-10"],
      habitDates: [],
      frozenDates: ["2026-03-09"],
      todayLocal: "2026-03-10",
      freezesPerMonth: 2,
    });
    expect(result.freezesUsedThisMonth).toBe(1);
    expect(result.freezesRemaining).toBe(1);
    expect(result.currentStreak).toBe(3);
    expect(result.longestStreak).toBe(3);
  });

  it("returns zeroes when there is no activity", () => {
    expect(
      computeJournalStreaks({
        entryDates: [],
        habitDates: [],
        frozenDates: [],
        todayLocal: "2026-12-17",
        freezesPerMonth: 2,
      })
    ).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      freezesUsedThisMonth: 0,
      freezesRemaining: 2,
      autoFreezeDatesToCreate: [],
    });
  });
});

describe("buildHighlightSegments", () => {
  it("marks case-insensitive matches without changing the source text", () => {
    const plain = "I felt CALM and grateful today.";
    const segments = buildHighlightSegments(plain, "calm");
    expect(segments.map((segment) => segment.text).join("")).toBe(plain);
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual([
      "CALM",
    ]);
  });

  it("keeps HTML and XSS-like characters as plain text", () => {
    const plain = '<script>alert("x")</script> hello <b>world</b>';
    const segments = buildHighlightSegments(plain, "hello");
    expect(segments.map((segment) => segment.text).join("")).toBe(plain);
    for (const segment of segments) {
      expect(Object.keys(segment).sort()).toEqual(["match", "text"]);
    }
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual([
      "hello",
    ]);
  });

  it("builds a bounded snippet window for matches far into a long body", () => {
    const plain = `PREFIX ${"word ".repeat(100)}coffee felt good ${"tail ".repeat(100)}omega`;
    const segments = buildHighlightSegments(plain, "coffee omega", 40);
    const joined = segments.map((segment) => segment.text).join("");
    expect(segments.some((segment) => segment.match && segment.text === "coffee")).toBe(true);
    expect(joined.length).toBeLessThanOrEqual(42);
    expect(joined.includes("PREFIX")).toBe(false);
    expect(joined.endsWith("…")).toBe(true);
  });

  it("highlights multiple terms inside one window", () => {
    const segments = buildHighlightSegments("I love coffee in the morning and tea at night.", "coffee morning");
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual([
      "coffee",
      "morning",
    ]);
  });
});

describe("computeHabitMoodCorrelation", () => {
  const dates = datesBetween("2026-01-01", 20);

  it("returns nothing below the overlapping-day threshold", () => {
    const shortDates = datesBetween("2026-01-01", 19);
    const insight = computeHabitMoodCorrelation({
      moodDays: shortDates.map((date, index) => ({ date, positive: index < 10 })),
      habitDays: shortDates.map((date, index) => ({
        habitId: "h1",
        habitName: "Morning walk",
        date,
        completed: index < 10,
      })),
    });
    expect(insight).toEqual([]);
  });

  it("returns nothing below the per-group minimum or gap threshold", () => {
    const belowGroup = computeHabitMoodCorrelation({
      moodDays: dates.map((date, index) => ({ date, positive: index < 10 })),
      habitDays: dates.map((date, index) => ({
        habitId: "h1",
        date,
        completed: index < 7,
      })),
    });
    expect(belowGroup).toEqual([]);

    const smallGap = computeHabitMoodCorrelation({
      moodDays: dates.map((date, index) => ({
        date,
        positive: index < 5 || (index >= 10 && index < 15),
      })),
      habitDays: dates.map((date, index) => ({
        habitId: "h1",
        date,
        completed: index < 10,
      })),
    });
    expect(smallGap).toEqual([]);
  });

  it("returns a deterministic association with rule metadata above thresholds", () => {
    const insights = computeHabitMoodCorrelation({
      moodDays: dates.map((date, index) => ({ date, positive: index < 9 })),
      habitDays: dates.map((date, index) => ({
        habitId: "h1",
        habitName: "Morning walk",
        date,
        completed: index < 10,
      })),
    });
    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({
      id: "habit-mood:h1",
      kind: "habit_mood",
      metadata: {
        rule: "habit_mood_v1",
        habitId: "h1",
        habitName: "Morning walk",
        overlappingDays: 20,
        completedDays: 10,
        notCompletedDays: 10,
        completedPositiveRate: 90,
        notCompletedPositiveRate: 0,
        gapPercentagePoints: 90,
        completedHigher: true,
        minOverlappingDays: 20,
        minCompletedDays: 8,
        minNotCompletedDays: 8,
        minGapPercentagePoints: 15,
      },
    });
  });

  it("keeps only the top two strongest associations in deterministic order", () => {
    const moodDays = dates.map((date, index) => ({ date, positive: index < 10 }));
    const habitDays = dates.flatMap((date, index) => [
      {
        habitId: "a",
        habitName: "Habit A",
        date,
        completed: index < 10,
      },
      {
        habitId: "b",
        habitName: "Habit B",
        date,
        completed: index < 9 || index === 10,
      },
      {
        habitId: "d",
        habitName: "Habit D",
        date,
        completed: index < 6 || (index >= 10 && index < 14),
      },
    ]);
    const insights = computeHabitMoodCorrelation({ moodDays, habitDays });
    expect(insights.map((insight) => insight.id)).toEqual([
      "habit-mood:a",
      "habit-mood:b",
    ]);
  });
});

describe("computeAnxiousTimeOfMonth", () => {
  const monthDays = datesBetween("2026-01-01", 30);

  it("returns nothing when fewer than six anxious days fall in a bucket", () => {
    const days = monthDays.map((date) => ({
      date,
      feelings: Number(date.slice(8)) <= 5 ? ["anxious"] : ["calm"],
    }));
    expect(computeAnxiousTimeOfMonth({ days })).toEqual([]);
  });

  it("returns nothing when the anxious rate is not 1.5x the other days", () => {
    const days = monthDays.map((date) => {
      const day = Number(date.slice(8));
      const anxious = ((day - 1) % 10) < 6;
      return { date, feelings: anxious ? ["anxious"] : ["calm"] };
    });
    expect(computeAnxiousTimeOfMonth({ days })).toEqual([]);
  });

  it("returns a deterministic insight with rule metadata above thresholds", () => {
    const days = monthDays.map((date) => {
      const day = Number(date.slice(8));
      const anxious = day <= 6 || day === 11 || day === 12;
      return { date, feelings: anxious ? ["anxious", "tired"] : ["calm"] };
    });
    const insights = computeAnxiousTimeOfMonth({ days });
    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({
      id: "anxious-time-of-month",
      kind: "anxious_time_of_month",
      metadata: {
        rule: "anxious_time_of_month_v1",
        bucket: "early",
        bucketAnxiousDays: 6,
        bucketTotalDays: 10,
        bucketAnxiousRate: 60,
        otherAnxiousRate: 10,
        ratio: 6,
        minAnxiousDays: 6,
        minRatio: 1.5,
      },
    });
  });
});
