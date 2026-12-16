import { requireSession } from "@/server/dal/auth-guard";
import { circleRepository } from "@/server/dal/circle-repository";
import { clientIp, inviteLookupLimiter } from "@/server/http/rate-limit";
import { jsonError, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ token: string }>;
}

/** Preview before consent: circle identity and what joining does, not member details. */
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    if (!inviteLookupLimiter.tryAcquire(`${clientIp(request.headers)}:${user.id}`)) {
      return jsonError(429, "RATE_LIMITED", "Too many requests. Please try again shortly.");
    }
    const { token } = await context.params;
    return Response.json(
      await circleRepository.getInviteForViewer(token, user.id, user.email)
    );
  } catch (error) {
    return routeErrorResponse(error);
  }
}
