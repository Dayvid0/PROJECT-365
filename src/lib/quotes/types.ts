/** Shared quote types. Kept free of the JSON dataset so clients never bundle it. */

export type QuoteSurface = "landing" | "today";

/** A curated record vendored from QuoteSlate (see `scripts/import-quotes.mjs`). */
export interface QuoteRecord {
  id: number;
  text: string;
  author: string;
  tags: string[];
}

/** The public shape returned by `GET /api/quotes/today` and the server helper. */
export interface DailyQuote {
  text: string;
  author: string;
  tags: string[];
  date: string;
  surface: string;
  attribution: string;
  attributionUrl: string;
  license: string;
}
