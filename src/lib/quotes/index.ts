import dataset from "./quotes.json";
import {
  QUOTE_ATTRIBUTION,
  QUOTE_ATTRIBUTION_URL,
  QUOTE_LICENSE,
} from "./fallback";
import { dayNumber, hashString } from "./seed";
import type { DailyQuote, QuoteRecord, QuoteSurface } from "./types";

interface QuoteDataset {
  source: string;
  sourceUrl: string;
  license: string;
  attribution: string;
  inputCount: number;
  count: number;
  quotes: QuoteRecord[];
}

const DATA = dataset as QuoteDataset;
const QUOTES = DATA.quotes;

/**
 * Landing copy leans toward steady, universal lines; Today rotates through the
 * themes that map to the four pillars. Every pool falls back to the full set,
 * so a thin tag can never leave the card empty.
 */
const LANDING_TAGS = [
  "wisdom",
  "inspiration",
  "motivation",
  "hope",
  "growth",
  "resilience",
  "purpose",
  "courage",
];

const TODAY_THEME_ROTATION = [
  "mindfulness",
  "growth",
  "resilience",
  "purpose",
  "courage",
  "gratitude",
  "perseverance",
  "patience",
  "hope",
  "integrity",
];

export const QUOTE_DATASET = {
  source: DATA.source,
  sourceUrl: DATA.sourceUrl,
  license: DATA.license,
  attribution: DATA.attribution,
  count: DATA.count,
} as const;

export function getAllQuotes(): QuoteRecord[] {
  return QUOTES;
}

export function getQuoteThemeForDate(date: string): string {
  const index = dayNumber(date) % TODAY_THEME_ROTATION.length;
  return TODAY_THEME_ROTATION[index] ?? TODAY_THEME_ROTATION[0]!;
}

function poolFor(surface: QuoteSurface, date: string): QuoteRecord[] {
  if (QUOTES.length === 0) return [];
  if (surface === "landing") {
    const filtered = QUOTES.filter((quote) =>
      quote.tags.some((tag) => LANDING_TAGS.includes(tag))
    );
    return filtered.length >= 20 ? filtered : QUOTES;
  }

  const theme = getQuoteThemeForDate(date);
  const filtered = QUOTES.filter((quote) => quote.tags.includes(theme));
  return filtered.length >= 20 ? filtered : QUOTES;
}

/**
 * Deterministic daily selection. The same date + surface + seed always returns
 * the same quote, and consecutive days advance through the pool.
 */
export function selectDailyQuote(options: {
  date: string;
  surface?: QuoteSurface;
  seed?: string;
}): DailyQuote {
  const { date, surface = "landing", seed = "" } = options;
  const pool = poolFor(surface, date);
  const source = pool.length > 0 ? pool : QUOTES;

  let quote = source[0];
  if (source.length > 1) {
    const mixed =
      (Math.imul(dayNumber(date), 2654435761) ^
        hashString(`${surface}:${seed}`)) >>>
      0;
    quote = source[mixed % source.length] ?? quote;
  }

  if (!quote) {
    return {
      id: null,
      text: "Begin again, gently. The next small step is enough.",
      author: "Daymark",
      tags: [],
      date,
      surface,
      attribution: QUOTE_ATTRIBUTION,
      attributionUrl: QUOTE_ATTRIBUTION_URL,
      license: QUOTE_LICENSE,
      source: DATA.source || "QuoteSlate",
    };
  }

  return {
    id: quote.id,
    text: quote.text,
    author: quote.author,
    tags: quote.tags,
    date,
    surface,
    attribution: DATA.attribution || QUOTE_ATTRIBUTION,
    attributionUrl: DATA.sourceUrl || QUOTE_ATTRIBUTION_URL,
    license: DATA.license || QUOTE_LICENSE,
    source: DATA.source || "QuoteSlate",
  };
}
