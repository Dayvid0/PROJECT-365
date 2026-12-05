import { selectDailyQuote } from "@/lib/quotes";
import { pickFallbackQuote } from "@/lib/quotes/fallback";
import type { QuoteSurface } from "@/lib/quotes/types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Public daily quote. Deterministic per date + surface + optional opaque seed,
 * so it can be cached at the edge and never calls a third-party service.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawDate = url.searchParams.get("date");
  const rawSurface = url.searchParams.get("surface");
  const rawSeed = url.searchParams.get("seed") ?? "";

  if (rawDate && !DATE_PATTERN.test(rawDate)) {
    return Response.json(
      {
        error: {
          code: "INVALID_DATE",
          message: "date must be a YYYY-MM-DD calendar date.",
        },
      },
      { status: 400 }
    );
  }

  const date = rawDate ?? utcToday();
  const surface: QuoteSurface = rawSurface === "today" ? "today" : "landing";
  const seed = rawSeed.slice(0, 64);

  const headers = {
    "Cache-Control":
      "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
  };

  try {
    return Response.json(
      { quote: selectDailyQuote({ date, surface, seed }) },
      { headers }
    );
  } catch {
    // The vendored dataset is compiled in, but never leave the card empty if a
    // future refactor breaks selection.
    return Response.json(
      { quote: pickFallbackQuote({ date, surface, seed }) },
      { headers }
    );
  }
}
