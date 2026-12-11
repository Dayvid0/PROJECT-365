import { describe, expect, it } from "vitest";
import {
  isCacheableApiUrl,
  isCacheableAppPath,
  isCacheableStaticUrl,
  privateCacheName,
} from "../offline";

describe("privateCacheName", () => {
  it("is deterministic and unique per user", () => {
    expect(privateCacheName("user-123")).toBe(privateCacheName("user-123"));
    expect(privateCacheName("user-123")).not.toBe(privateCacheName("user-124"));
    expect(privateCacheName("user-123")).toMatch(/^daymark-private-v\d+-/);
  });

  it("encodes characters that could collide with cache path separators", () => {
    expect(privateCacheName("a/b")).not.toBe(privateCacheName("a%2Fb"));
    expect(privateCacheName("a/b")).not.toContain("/");
    expect(privateCacheName("user@example.com")).toContain("%40");
  });
});

describe("isCacheableAppPath", () => {
  it("allows the read-only workspace pages and their supported detail routes", () => {
    for (const path of [
      "/app",
      "/app/",
      "/app/today",
      "/app/grid",
      "/app/analytics",
      "/app/finance",
      "/app/finance/transactions",
      "/app/habits",
      "/app/habits/habit-1",
    ]) {
      expect(isCacheableAppPath(path), path).toBe(true);
    }
  });

  it("rejects settings, discovery, moderation, auth and unrelated routes", () => {
    for (const path of [
      "/app/settings",
      "/app/discover",
      "/app/moderation",
      "/app/privacy",
      "/app/circles",
      "/app/circles/circle-1",
      "/app/accountability",
      "/app/accountability/invites/token",
      "/app/finance/anything-else",
      "/app/today/extra",
      "/app/financexyz",
      "/",
      "/login",
      "/usage-dashboard",
    ]) {
      expect(isCacheableAppPath(path), path).toBe(false);
    }
  });

  it("rejects absolute URLs, traversal and empty paths", () => {
    for (const path of [
      "",
      "https://example.com/app/today",
      "//example.com/app/today",
      "/app/../settings",
      "/app/%2e%2e/settings",
      "/app\\today",
      "/app/today?next=/app/settings",
    ]) {
      expect(isCacheableAppPath(path), path).toBe(false);
    }
  });
});

describe("isCacheableApiUrl", () => {
  it("allows only the read endpoints needed by cached pages", () => {
    for (const url of [
      "/api/workspace/bootstrap",
      "/api/workspace/logs?month=2026-05",
      "/api/workspace/snapshots/2026-05",
      "/api/workspace/analytics?months=12",
      "/api/workspace/finance/bootstrap?period=month&month=2026-05",
    ]) {
      expect(isCacheableApiUrl(url), url).toBe(true);
    }
  });

  it("rejects mutations even on an allowlisted URL", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
      expect(isCacheableApiUrl("/api/workspace/logs", method), method).toBe(false);
      expect(isCacheableApiUrl("/api/workspace/bootstrap", method), method).toBe(false);
    }
  });

  it("rejects other workspace reads, platform/auth, exports and usage routes", () => {
    for (const url of [
      "/api/workspace/habits",
      "/api/workspace/habits/habit-1",
      "/api/workspace/finance/export",
      "/api/workspace/finance/import/preview",
      "/api/workspace/export?format=json",
      "/api/workspace/circles/circle-1",
      "/api/workspace/circles",
      "/api/workspace/circles/circle-1/challenges",
      "/api/workspace/circles/circle-1/shared",
      "/api/workspace/partner/reports",
      "/api/workspace/weekly-review?week=2026-05-01",
      "/api/workspace/offline-session",
      "/api/workspace/circles/invites/shared",
      "/api/workspace/circles/circle-1/shared/grant-1/reactions",
      "/api/workspace/partner/invites",
      "/api/workspace/safety/reports",
      "/api/workspace/discovery/challenges",
      "/api/platform/events",
      "/api/platform/report",
      "/api/auth/session",
      "/usage-dashboard",
      "/api/health",
    ]) {
      expect(isCacheableApiUrl(url), url).toBe(false);
    }
  });

  it("rejects cross-origin, traversal and malformed segment URLs", () => {
    for (const url of [
      "https://example.com/api/workspace/bootstrap",
      "//example.com/api/workspace/bootstrap",
      "/api/workspace/snapshots/%2e%2e%2fauth",
      "/api/workspace/snapshots/2026-05/extra",
      "/api/workspace/snapshots/not-a-month",
      "/api/workspace/circles/circle-1/shared/../invites",
      "/api/workspace\\bootstrap",
    ]) {
      expect(isCacheableApiUrl(url), url).toBe(false);
    }
  });
});

describe("isCacheableStaticUrl", () => {
  it("allows Next static assets, icons, manifest and the offline fallback", () => {
    for (const url of [
      "/_next/static/chunks/main.js",
      "/_next/static/css/app.css",
      "/favicon.ico",
      "/apple-touch-icon.png",
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/manifest.webmanifest",
      "/offline",
    ]) {
      expect(isCacheableStaticUrl(url), url).toBe(true);
    }
  });

  it("rejects app data, service worker and unrelated public files", () => {
    for (const url of [
      "/sw.js",
      "/_next/static",
      "/_next/image?url=secret.png",
      "/icons/../private.txt",
      "/images/landing/runner.jpg",
      "/app/today",
      "/api/workspace/bootstrap",
      "/usage-dashboard",
      "https://example.com/_next/static/chunk.js",
    ]) {
      expect(isCacheableStaticUrl(url), url).toBe(false);
    }
  });
});
