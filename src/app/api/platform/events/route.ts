import { z } from "zod";
import { SCREENS, VIEWPORTS } from "@/domain/platform-analytics";
import { getOptionalSession } from "@/server/dal/auth-guard";
import { clientIp, telemetryEventIpLimiter, telemetryEventVisitorLimiter } from "@/server/http/rate-limit";
import { appendEvent, consentingVisitor } from "@/server/platform-usage/collection";
import { usageBody } from "@/server/platform-usage/input";

const clientEvent = z.discriminatedUnion("name", [
  z.strictObject({
    id: z.uuid(),
    name: z.literal("screen_viewed"),
    screen: z.enum(SCREENS),
    viewport: z.enum(VIEWPORTS),
  }),
  z.strictObject({ id: z.uuid(), name: z.literal("weekly_review_opened") }),
]);

/** Write-only. No read or user-level export endpoint. Core mutations are counted server-side. */
export async function POST(request: Request) {
  if (!telemetryEventIpLimiter.tryAcquire(clientIp(request.headers))) {
    return new Response(null, { status: 429 });
  }
  const visitor = consentingVisitor(request.headers);
  if (!visitor) return new Response(null, { status: 204 });
  if (!telemetryEventVisitorLimiter.tryAcquire(visitor)) {
    return new Response(null, { status: 429 });
  }
  const input = await usageBody(request);
  if (input instanceof Response) return input;
  const event = clientEvent.safeParse(input.body);
  if (!event.success) return new Response(null, { status: 400 });
  if (
    (event.data.name === "weekly_review_opened" ||
      !["landing", "login", "register"].includes(event.data.screen)) &&
    !(await getOptionalSession())
  )
    return new Response(null, { status: 401 });
  try {
    await appendEvent(visitor, event.data, event.data.id);
  } catch {
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
