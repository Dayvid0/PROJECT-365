import { deliverDueNewYearPush } from "@/server/campaign-push";

export const dynamic = "force-dynamic";
// The dispatcher runs under a 45-second time budget.
export const maxDuration = 60;

/**
 * Campaign announcement push sweep for ETHOS 2027. Secured by CRON_SECRET
 * (Vercel sends `Authorization: Bearer <secret>`). Dispatches only when the
 * campaign flag and VAPID keys are configured; there is no global UTC push
 * time. Delivery follows each recipient's local date (never before local
 * 2027-01-01) and is scheduled every 15 minutes.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (process.env.NODE_ENV === "production" && !secret) {
    console.error("[cron/new-year] CRON_SECRET is not configured.");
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
    const result = await deliverDueNewYearPush(new Date());
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/new-year] failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return Response.json(
      { error: { code: "INTERNAL_ERROR", message, detail: message } },
      { status: 500 }
    );
  }
}
