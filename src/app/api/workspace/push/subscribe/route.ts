import { pushSubscriptionSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

/**
 * Stores this browser's Web Push subscription for the signed-in user. Delivery
 * is opt-in per account: the server only sends when a policy allows it.
 */
export async function PUT(request: Request) {
  try {
    const { user } = await requireSession();
    const body = await readJson(request, pushSubscriptionSchema);
    await workspaceRepository.savePushSubscription(user.id, body.endpoint, body.keys);
    return Response.json({ subscription: { endpoint: body.endpoint, keys: body.keys } });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
