import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionCookie: vi.fn(),
  getSession: vi.fn(async () => null),
}));

vi.mock("better-auth/cookies", () => ({ getSessionCookie: mocks.getSessionCookie }));
vi.mock("@/server/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));

import { config, proxy } from "@/proxy";

describe("proxy auth boundary", () => {
  it("matches nested usage-dashboard routes", () => {
    expect(config.matcher).toContain("/usage-dashboard");
    expect(config.matcher).toContain("/usage-dashboard/:path*");
  });

  it("redirects unauthenticated nested dashboard requests to login with a private no-store response", async () => {
    mocks.getSessionCookie.mockReturnValue(undefined);
    const request = new NextRequest("http://localhost/usage-dashboard/users/acct_abc");
    const response = await proxy(request);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/login?callbackURL=%2Fusage-dashboard%2Fusers%2Facct_abc"
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("passes authenticated nested dashboard requests through without redirecting", async () => {
    mocks.getSessionCookie.mockReturnValue("session-token");
    const request = new NextRequest("http://localhost/usage-dashboard/users/acct_abc", {
      headers: { cookie: "better-auth.session_token=session-token" },
    });
    const response = await proxy(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
