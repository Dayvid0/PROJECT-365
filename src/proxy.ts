import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { isCacheableAppPath, WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { sanitizeCallbackUrl } from "@/lib/redirect";
import { auth } from "@/server/auth";

/**
 * Fast network-boundary redirect only. Every page and route handler still
 * resolves the live Better Auth session server-side before trusting data.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (
    pathname === "/app" ||
    pathname.startsWith("/app/") ||
    pathname === "/onboarding" ||
    pathname === "/usage-dashboard" ||
    pathname.startsWith("/usage-dashboard/")
  ) {
    if (!getSessionCookie(request)) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set(
        "callbackURL",
        sanitizeCallbackUrl(`${pathname}${search}`)
      );
      const response = NextResponse.redirect(loginUrl);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }

    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    // Only full documents requested by the worker's offline preparation need
    // labeling. Never label RSC, auth, social, or owner-dashboard responses.
    if (request.headers.get("X-Daymark-Offline-Prepare") === "1" && isCacheableAppPath(pathname)) {
      const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
      if (session?.user) response.headers.set(WORKSPACE_SCOPE_HEADER, session.user.id);
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/app", "/app/:path*", "/onboarding", "/usage-dashboard", "/usage-dashboard/:path*"],
};
