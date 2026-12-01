import { pushSendSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { deliverDueHabitReminder } from "@/server/push";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

/**
 * Asks the server to send the current due habit nudge as an OS push. Quiet
 * hours, the account switch, the per-habit reminder, and completion all gate the
 * send; the caller only invokes this when the in-app evaluation said "due".
 */
export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const body = await readJson(request, pushSendSchema);
    const outcome = await deliverDueHabitReminder(user.id, body.habitId, new Date());
    return Response.json({ sent: outcome.delivered, failure: outcome.failure ?? null });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
