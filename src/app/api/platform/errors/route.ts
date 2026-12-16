import { z } from "zod";
import { SCREENS } from "@/domain/platform-analytics";
import { consentingVisitor } from "@/server/platform-usage/collection";
import { clientIp, telemetryErrorIpLimiter, telemetryErrorVisitorLimiter } from "@/server/http/rate-limit";
import { recordPlatformError } from "@/server/platform-usage/errors";
import { usageBody } from "@/server/platform-usage/input";

const clientError = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(100),
  message: z.string().min(1).max(300),
  screen: z.enum(SCREENS).optional(),
});

/**
 * Client error beacon. Same consent gate as usage events: without an opted-in
 * browser this silently no-ops (204) so nothing is ever recorded against the
 * visitor's choice. Server errors are recorded directly, not via this route.
 */
export async function POST(request: Request) {
  if (!telemetryErrorIpLimiter.tryAcquire(clientIp(request.headers))) {
    return new Response(null, { status: 429 });
  }
  const visitor = consentingVisitor(request.headers);
  if (!visitor) return new Response(null, { status: 204 });
  if (!telemetryErrorVisitorLimiter.tryAcquire(visitor)) {
    return new Response(null, { status: 429 });
  }
  const input = await usageBody(request);
  if (input instanceof Response) return input;
  const parsed = clientError.safeParse(input.body);
  if (!parsed.success) return new Response(null, { status: 400 });
  await recordPlatformError({
    source: "client",
    id: parsed.data.id,
    name: parsed.data.name,
    message: parsed.data.message,
    screen: parsed.data.screen ?? null,
  });
  return new Response(null, { status: 204 });
}
