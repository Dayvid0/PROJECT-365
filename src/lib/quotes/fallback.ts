import { dayNumber, hashString } from "./seed";
import type { DailyQuote, QuoteRecord, QuoteSurface } from "./types";

/**
 * A small, hand-picked slice of the same curated QuoteSlate set. Used while the
 * daily quote request is in flight, and if it fails (offline / blocked), so the
 * Today screen always has calm, attributed copy instead of an empty card.
 */
export const FALLBACK_QUOTES: QuoteRecord[] = [
  {
    id: 961,
    text: "Waste no more time arguing about what a good man should be. Be one.",
    author: "Marcus Aurelius",
    tags: ["inspiration", "motivation", "wisdom"],
  },
  {
    id: 559,
    text: "With the new day comes new strength and new thoughts.",
    author: "Eleanor Roosevelt",
    tags: ["motivation", "resilience", "wisdom"],
  },
  {
    id: 532,
    text: "Things that were hard to bear are sweet to remember.",
    author: "Seneca the Younger",
    tags: ["inspiration", "motivation", "wisdom"],
  },
  {
    id: 222,
    text: "Our strength grows out of our weaknesses.",
    author: "Ralph Waldo Emerson",
    tags: ["change", "perseverance", "resilience"],
  },
  {
    id: 243,
    text: "When you learn, teach. When you get, give.",
    author: "Maya Angelou",
    tags: ["growth", "knowledge", "wisdom"],
  },
  {
    id: 313,
    text: "Anticipate the difficult by managing the easy.",
    author: "Laozi",
    tags: ["leadership", "resilience", "wisdom"],
  },
  {
    id: 655,
    text: "Difficulties are things that show a person what they are.",
    author: "Epictetus",
    tags: ["wisdom"],
  },
  {
    id: 237,
    text: "Resolutely train yourself to attain peace.",
    author: "Buddha",
    tags: ["mindfulness"],
  },
  {
    id: 361,
    text: "Let the beauty of what you love be what you do.",
    author: "Rumi",
    tags: ["love"],
  },
  {
    id: 1665,
    text: "We all live with the objective of being happy; our lives are all different and yet the same.",
    author: "Anne Frank",
    tags: ["inspiration", "life", "purpose"],
  },
];

export const QUOTE_ATTRIBUTION = "Quotes powered by the QuoteSlate API";
export const QUOTE_ATTRIBUTION_URL = "https://github.com/Musheer360/QuoteSlate";
export const QUOTE_LICENSE = "MIT";

/**
 * Deterministic fallback selection. Mirrors the server's daily rotation closely
 * enough that the card does not visibly jump when the request resolves.
 */
export function pickFallbackQuote(options: {
  date: string;
  surface: QuoteSurface | string;
  seed?: string;
}): DailyQuote {
  const { date, surface, seed = "" } = options;
  const index =
    (dayNumber(date) * 131 + hashString(`${surface}:${seed}`)) %
    FALLBACK_QUOTES.length;
  const quote = FALLBACK_QUOTES[index] ?? FALLBACK_QUOTES[0]!;

  return {
    id: quote.id,
    text: quote.text,
    author: quote.author,
    tags: quote.tags,
    date,
    surface: String(surface),
    attribution: QUOTE_ATTRIBUTION,
    attributionUrl: QUOTE_ATTRIBUTION_URL,
    license: QUOTE_LICENSE,
    source: "QuoteSlate",
  };
}
