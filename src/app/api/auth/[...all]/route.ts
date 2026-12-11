import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";
import {
  clearLoginFailures,
  getLoginLock,
  normalizeLoginEmail,
  recordLoginFailure,
} from "@/server/dal/login-attempts";

export const dynamic = "force-dynamic";

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

/**
 * Email sign-in additionally enforces a per-account lockout (5 consecutive
 * failures lock the account for 15 minutes), layered under Better Auth's
 * per-IP rate limiting. Attempts are tracked by normalized email whether or
 * not the account exists, so lock responses reveal nothing about existence.
 * All other auth routes pass straight through.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  if (!url.pathname.endsWith("/sign-in/email")) {
    return handler.POST(request);
  }

  let email: string | null = null;
  try {
    const body = (await request.clone().json()) as { email?: unknown };
    if (typeof body.email === "string" && body.email.trim()) {
      email = normalizeLoginEmail(body.email);
    }
  } catch {
    // Malformed body: let Better Auth produce the validation error.
  }
  if (!email) return handler.POST(request);

  const lock = await getLoginLock(email);
  if (lock.locked) {
    return Response.json(
      {
        code: "TOO_MANY_FAILED_ATTEMPTS",
        message: `Too many failed sign-in attempts for this account. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minutes.`,
      },
      { status: 429, headers: { "Retry-After": String(lock.retryAfterSeconds) } },
    );
  }

  const response = await handler.POST(request);
  if (response.status === 401) {
    await recordLoginFailure(email);
  } else if (response.status >= 200 && response.status < 300) {
    await clearLoginFailures(email);
  }
  return response;
}
