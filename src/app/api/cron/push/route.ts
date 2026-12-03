import { deliverDuePushesForAllUsers } from "@/server/push";

export const dynamic = "force-dynamic";

/**
 * Server-side sweep for due habit reminders. Vercel invokes this on the cron
 * schedule in vercel.json so pushes can fire even when no tab is open.
 * Secured by CRON_SECRET (Vercel sends `Authorization: Bearer <secret>`).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (process.env.NODE_ENV === "production" && !secret) {
    console.error("[cron/push] CRON_SECRET is not configured.");
    return Response.json(
      { error: { code: "MISCONFIGURED", message: "CRON_SECRET is not configured." } },
      { status: 503 }
    );
  }
  if (secret) {
    const auth = request.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${secret}`) {
      return Response.json({ error: { code: "UNAUTHORIZED", message: "Invalid cron secret." } }, { status: 401 });
    }
  }
  try {
    const result = await deliverDuePushesForAllUsers(new Date());
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/push] failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return Response.json({ error: { code: "INTERNAL_ERROR", message, detail: message } }, { status: 500 });
  }
}