import { requireSession } from "@/server/dal/auth-guard";
import { getDailyQuote } from "@/server/dal/quote-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { selectDailyQuote } from "@/lib/quotes";

export const dynamic = "force-dynamic";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The signed-in person's daily quote. Always private: the resolved quote is
 * cached in Daymark's database, never in a shared edge cache.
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
    const { user } = await requireSession();
    const quote = await getDailyQuote({
      subject: user.id,
      surface: "today",
      date,
    });
    return Response.json({ quote }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    // Preserve auth failures instead of silently serving an anonymous quote.
    if (isAuthError(error)) return routeErrorResponse(error);

    console.error("[api/quotes/today] falling back to the vendored selector:", error);
    return Response.json(
      { quote: selectDailyQuote({ date, surface: "today", seed }) },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }
}

function isAuthError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    (error as { statusCode?: unknown }).statusCode === 401
  );
}
