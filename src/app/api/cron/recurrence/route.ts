import { addMonthsToDateKey } from "@/domain/tasks";
import { taskRepository } from "@/server/dal/task-repository";

export const dynamic = "force-dynamic";

/**
 * Extends active task recurrence rules so future occurrences exist up to the
 * 12-month horizon. Idempotent: unique (userId, recurrenceRuleId, occurrenceOn)
 * + ON CONFLICT DO NOTHING means retries/concurrent runs never duplicate rows.
 * Secured by CRON_SECRET (Vercel sends `Authorization: Bearer <secret>`).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (process.env.NODE_ENV === "production" && !secret) {
    console.error("[cron/recurrence] CRON_SECRET is not configured.");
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
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const throughDate = addMonthsToDateKey(today, 12);
    const result = await taskRepository.ensureAllOccurrences(throughDate, now);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/recurrence] failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return Response.json({ error: { code: "INTERNAL_ERROR", message } }, { status: 500 });
  }
}
