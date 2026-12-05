import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAllQuotes,
  getQuoteThemeForDate,
  QUOTE_DATASET,
  selectDailyQuote,
} from "./index";
import { FALLBACK_QUOTES, pickFallbackQuote } from "./fallback";
import { quoteSeed } from "./seed";

const DATE = "2026-12-05";

const quoteRepository = vi.hoisted(() => ({
  getDailyQuote: vi.fn(),
  landingSubject: vi.fn(() => "landing"),
}));
const authGuard = vi.hoisted(() => ({
  requireSession: vi.fn(),
}));

vi.mock("@/server/dal/quote-repository", () => quoteRepository);
vi.mock("@/server/dal/auth-guard", () => authGuard);

import { GET as getTodayQuote } from "@/app/api/quotes/today/route";
import { GET as getLandingQuote } from "@/app/api/quotes/landing/route";
import { UnauthorizedError } from "@/server/dal/errors";

const QUOTE = {
  id: 961,
  text: "Waste no more time arguing about what a good man should be. Be one.",
  author: "Marcus Aurelius",
  tags: ["wisdom"],
  date: DATE,
  surface: "today",
  attribution: "Quotes powered by the QuoteSlate API",
  attributionUrl: "https://github.com/Musheer360/QuoteSlate",
  license: "MIT",
  source: "QuoteSlate",
};

describe("vendored quote dataset", () => {
  it("keeps a large, attributed QuoteSlate snapshot", () => {
    expect(QUOTE_DATASET.source).toBe("QuoteSlate");
    expect(QUOTE_DATASET.license).toBe("MIT");
    expect(QUOTE_DATASET.count).toBeGreaterThan(2_000);
    expect(getAllQuotes()).toHaveLength(QUOTE_DATASET.count);
  });

  it("contains only usable, unique quote text", () => {
    const quotes = getAllQuotes();
    const seen = new Set<string>();

    for (const quote of quotes) {
      expect(quote.text.length).toBeGreaterThanOrEqual(30);
      expect(quote.text.length).toBeLessThanOrEqual(160);
      expect(quote.author.length).toBeGreaterThan(0);
      expect(seen.has(quote.text.toLowerCase())).toBe(false);
      seen.add(quote.text.toLowerCase());
    }
  });
});

describe("daily quote selection", () => {
  it("is deterministic for the same date, surface, and seed", () => {
    const first = selectDailyQuote({
      date: DATE,
      surface: "today",
      seed: quoteSeed("user-a"),
    });
    const second = selectDailyQuote({
      date: DATE,
      surface: "today",
      seed: quoteSeed("user-a"),
    });

    expect(second).toEqual(first);
  });

  it("advances between consecutive days", () => {
    const first = selectDailyQuote({ date: "2026-12-05", surface: "landing" });
    const second = selectDailyQuote({ date: "2026-12-06", surface: "landing" });

    expect(second.text).not.toBe(first.text);
  });

  it("varies by person on the Today surface", () => {
    const a = selectDailyQuote({
      date: DATE,
      surface: "today",
      seed: quoteSeed("user-a"),
    });
    const b = selectDailyQuote({
      date: DATE,
      surface: "today",
      seed: quoteSeed("user-b"),
    });

    expect(a.text).not.toBe(b.text);
  });

  it("matches the day's theme pool on the Today surface", () => {
    const quote = selectDailyQuote({
      date: DATE,
      surface: "today",
      seed: quoteSeed("user-a"),
    });

    expect(quote.tags).toContain(getQuoteThemeForDate(DATE));
    expect(quote.attribution).toContain("QuoteSlate");
    expect(quote.attributionUrl).toBe("https://github.com/Musheer360/QuoteSlate");
    expect(quote.id).toBeTypeOf("number");
  });

  it("returns the same landing quote for the same day", () => {
    expect(selectDailyQuote({ date: DATE, surface: "landing" })).toEqual(
      selectDailyQuote({ date: DATE, surface: "landing" })
    );
  });
});

describe("fallback quote", () => {
  it("is always available and attributed", () => {
    const quote = pickFallbackQuote({
      date: DATE,
      surface: "today",
      seed: "abc",
    });

    expect(FALLBACK_QUOTES.some((item) => item.text === quote.text)).toBe(true);
    expect(quote.author.length).toBeGreaterThan(0);
    expect(quote.attribution).toContain("QuoteSlate");
    expect(quote.id).toBeTypeOf("number");
  });
});

describe("quote API routes", () => {
  beforeEach(() => {
    quoteRepository.getDailyQuote.mockReset();
    quoteRepository.landingSubject.mockClear();
    authGuard.requireSession.mockReset();
    authGuard.requireSession.mockResolvedValue({
      user: { id: "user-1" },
      session: { id: "session-1" },
    });
  });

  it("serves the account's Today quote without public caching", async () => {
    quoteRepository.getDailyQuote.mockResolvedValue(QUOTE);

    const response = await getTodayQuote(
      new Request(`https://daymark.test/api/quotes/today?date=${DATE}&seed=abc`)
    );
    const payload = (await response.json()) as {
      quote: { text: string; author: string; date: string };
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(payload.quote.date).toBe(DATE);
    expect(payload.quote.text.length).toBeGreaterThan(0);
    expect(payload.quote.author.length).toBeGreaterThan(0);
    expect(quoteRepository.getDailyQuote).toHaveBeenCalledWith({
      subject: "user-1",
      surface: "today",
      date: DATE,
    });
  });

  it("serves a public, shared landing quote without a session", async () => {
    quoteRepository.getDailyQuote.mockResolvedValue({ ...QUOTE, surface: "landing" });

    const response = await getLandingQuote(
      new Request(`https://daymark.test/api/quotes/landing?date=${DATE}`)
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=3600");
    expect(authGuard.requireSession).not.toHaveBeenCalled();
    expect(quoteRepository.getDailyQuote).toHaveBeenCalledWith({
      subject: "landing",
      surface: "landing",
      date: DATE,
    });
  });

  it("rejects a malformed date", async () => {
    const response = await getTodayQuote(
      new Request("https://daymark.test/api/quotes/today?date=12-05-2026")
    );

    expect(response.status).toBe(400);
    expect(quoteRepository.getDailyQuote).not.toHaveBeenCalled();
  });

  it("returns 401 instead of a quote when Today is unauthenticated", async () => {
    authGuard.requireSession.mockRejectedValue(new UnauthorizedError());

    const response = await getTodayQuote(
      new Request(`https://daymark.test/api/quotes/today?date=${DATE}`)
    );

    expect(response.status).toBe(401);
    expect(quoteRepository.getDailyQuote).not.toHaveBeenCalled();
  });

  it("keeps the landing card populated if the database is unavailable", async () => {
    quoteRepository.getDailyQuote.mockRejectedValue(new Error("database offline"));

    const response = await getLandingQuote(
      new Request(`https://daymark.test/api/quotes/landing?date=${DATE}`)
    );
    const payload = (await response.json()) as { quote: { text: string; author: string } };

    expect(response.status).toBe(200);
    expect(payload.quote.text.length).toBeGreaterThan(0);
    expect(payload.quote.author.length).toBeGreaterThan(0);
  });
});
