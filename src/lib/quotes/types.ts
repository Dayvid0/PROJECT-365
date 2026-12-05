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
  /** QuoteSlate id; null only for the tiny client-side fallback. */
  id: number | null;
  text: string;
  author: string;
  tags: string[];
  date: string;
  surface: string;
  attribution: string;
  attributionUrl: string;
  license: string;
  source: string;
}

/** A quote the signed-in person explicitly saved. */
export interface SavedQuote {
  id: number;
  text: string;
  author: string;
  tags: string[];
  attribution: string;
  attributionUrl: string;
  license: string;
  source: string;
  savedAt: string;
}
