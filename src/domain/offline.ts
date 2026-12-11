/**
 * Framework-free rules for ETHOS's offline caches.
 *
 * `public/sw.js` keeps a deliberately small copy of these rules because a
 * service worker cannot import application modules. Keep both files in sync.
 */

/** Private caches are versioned so an upgrade can drop stale user snapshots. */
const PRIVATE_CACHE_PREFIX = "daymark-private-v4-";
export const WORKSPACE_SCOPE_HEADER = "X-Daymark-Workspace";

const CACHEABLE_APP_PATHS = new Set([
  "/app",
  "/app/today",
  "/app/grid",
  "/app/analytics",
  "/app/finance",
  "/app/finance/accounts",
  "/app/finance/budgets",
  "/app/finance/debts",
  "/app/finance/goals",
  "/app/finance/reports",
  "/app/finance/transactions",
  "/app/habits",
]);

const HABIT_DETAIL_PATH = /^\/app\/habits\/[A-Za-z0-9_-]{1,128}$/;

const CACHEABLE_API_PATHS = new Set([
  "/api/workspace/bootstrap",
  "/api/workspace/logs",
  "/api/workspace/analytics",
  "/api/workspace/finance/bootstrap",
]);

const SNAPSHOT_PATH = /^\/api\/workspace\/snapshots\/\d{4}-(0[1-9]|1[0-2])$/;

const CACHEABLE_STATIC_PATHS = new Set([
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/manifest.webmanifest",
  "/offline",
]);

const CACHEABLE_ICON_PATH = /^\/icons\/[A-Za-z0-9._-]+\.(?:png|svg|ico|webp)$/;

/** Deterministic, collision-free cache name for one authenticated user. */
export function privateCacheName(userId: string): string {
  return `${PRIVATE_CACHE_PREFIX}${encodeURIComponent(userId)}`;
}

/**
 * Accepts only same-origin relative paths. Absolute URLs, traversal, encoded
 * separators and path traversal are rejected before allowlist checks.
 */
function normalizePath(value: string): string | null {
  if (!value || /^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith("//")) {
    return null;
  }

  const path = value.split(/[?#]/)[0] ?? "";
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path.includes("\\") || /%2f|%5c/i.test(path)) return null;
  if (path.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))) {
    return null;
  }

  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** Workspace HTML pages that may be stored for offline, read-only viewing. */
export function isCacheableAppPath(pathname: string): boolean {
  // This helper takes a URL pathname; query strings are handled by the caller.
  if (pathname.includes("?") || pathname.includes("#")) return false;
  const path = normalizePath(pathname);
  if (!path) return false;
  return CACHEABLE_APP_PATHS.has(path) || HABIT_DETAIL_PATH.test(path);
}

/**
 * Read-only workspace GETs used by the cacheable pages.
 *
 * Method checking is part of the contract: pass the request method when the
 * caller has it. The service worker also refuses non-GET requests outright.
 */
export function isCacheableApiUrl(url: string, method = "GET"): boolean {
  if (method.toUpperCase() !== "GET") return false;

  const path = normalizePath(url);
  if (!path) return false;
  return CACHEABLE_API_PATHS.has(path) || SNAPSHOT_PATH.test(path);
}

/** Public assets that are safe to serve from the shared static cache. */
export function isCacheableStaticUrl(url: string): boolean {
  const path = normalizePath(url);
  if (!path) return false;
  if (CACHEABLE_STATIC_PATHS.has(path)) return true;
  if (CACHEABLE_ICON_PATH.test(path)) return true;
  return path.startsWith("/_next/static/") && path.length > "/_next/static/".length;
}
