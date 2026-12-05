import { syncQuotes } from "@/server/dal/quote-repository";

export const dynamic = "force-dynamic";

/**
 * Refreshes Daymark's quote table from the vendored QuoteSlate snapshot.
 * Vercel invokes this on the schedule in vercel.json, so page opens never make
 * a third-party request. Secured by CRON_SECRET (Vercel sends
 * `Authorization: Bearer <secret>`).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (process.env.NODE_ENV === "production" && !secret) {
    console.error("[cron/quotes] CRON_SECRET is not configured.");
    return Response.json(
      { error: { code: "MISCONFIGURED", message: "CRON_SECRET is not configured." } },
      { status: 503 }
    );
  }
  if (secret) {
    const auth = request.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${secret}`) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", message: "Invalid cron secret." } },
        { status: 401 }
      );
    }
  }

  try {
    const result = await syncQuotes();
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/quotes] failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return Response.json(
      { error: { code: "INTERNAL_ERROR", message, detail: message } },
      { status: 500 }
    );
  }
}
