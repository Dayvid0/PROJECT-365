import { requireSession } from "@/server/dal/auth-guard";
import { deliverTestPush } from "@/server/push";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

/** Sends a test push to the signed-in user's stored subscription(s). */
export async function POST() {
  try {
    const { user } = await requireSession();
    const outcome = await deliverTestPush(user.id);
    return Response.json({ sent: outcome.delivered, failure: outcome.failure ?? null, endpoint: outcome.endpoint ?? null });
  } catch (error) {
    console.error("[push/test] failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return Response.json({ error: { code: "INTERNAL_ERROR", message, detail: message } }, { status: 500 });
  }
}