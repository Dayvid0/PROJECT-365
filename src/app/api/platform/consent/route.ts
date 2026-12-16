import { NextResponse } from "next/server";
import { z } from "zod";
import { CHOICE_COOKIE } from "@/domain/platform-analytics";
import {
  allowBrowser,
  CONSENT_DAYS,
  forgetBrowser,
  privacySignal,
  VISITOR_COOKIE,
} from "@/server/platform-usage/collection";
import { platformUsageEnabled } from "@/server/platform-usage/config";
import { clientIp, consentIpLimiter } from "@/server/http/rate-limit";
import { usageBody } from "@/server/platform-usage/input";

export async function POST(request: Request) {
  if (!consentIpLimiter.tryAcquire(clientIp(request.headers))) {
    return new Response(null, { status: 429 });
  }
  const input = await usageBody(request);
  if (input instanceof Response) return input;
  const parsed = z.strictObject({ enabled: z.boolean() }).safeParse(input.body);
  if (!parsed.success) return new Response(null, { status: 400 });
  const enable = parsed.data.enabled;
  if (enable && (!platformUsageEnabled() || privacySignal(request.headers)))
    return new Response(null, { status: 403 });
  const options = {
    sameSite: "lax",
    secure: input.origin.startsWith("https://"),
    path: "/",
    maxAge: CONSENT_DAYS * 86_400,
  } as const;
  try {
    const token = enable
      ? await allowBrowser(request.headers)
      : await forgetBrowser(request.headers);
    const response = new NextResponse(null, { status: 204 });
    const lifetime = { ...options, maxAge: enable ? options.maxAge : 0 };
    response.cookies.set(VISITOR_COOKIE, token || "", { ...lifetime, httpOnly: true });
    response.cookies.set(CHOICE_COOKIE, enable ? "yes" : "", lifetime);
    return response;
  } catch {
    const response = new NextResponse(null, { status: 503 });
    // Stop new measurements immediately, but keep the signed cookie for an erasure retry.
    if (!enable) response.cookies.set(CHOICE_COOKIE, "erase-pending", options);
    return response;
  }
}
