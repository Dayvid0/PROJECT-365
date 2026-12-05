import { getDailyQuote, landingSubject } from "@/server/dal/quote-repository";
import { pickFallbackQuote } from "@/lib/quotes/fallback";

export const dynamic = "force-dynamic";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Shared, anonymous quote for the public landing page. Safe to cache at the
 * edge because every visitor sees the same subject/day pair.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawDate = url.searchParams.get("date");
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
  const seed = rawSeed.slice(0, 64);

  try {
    const quote = await getDailyQuote({
      subject: landingSubject(),
      surface: "landing",
      date,
    });
    return Response.json({ quote }, { headers: { "Cache-Control": CACHE_CONTROL } });
  } catch (error) {
    console.error("[api/quotes/landing] falling back to the vendored selector:", error);
    return Response.json(
      { quote: pickFallbackQuote({ date, surface: "landing", seed }) },
      { headers: { "Cache-Control": CACHE_CONTROL } }
    );
  }
}
