/* ETHOS: public assets and a single, server-confirmed offline workspace.
 * Keep the allowlists in sync with src/domain/offline.ts. Never cache auth,
 * owner, social, export, or RSC responses; never replay writes here.
 */
const VERSION = "v9";
const BUILD = "sw-2026-12-30-ethos";
const DEBUG = "daymark-debug";
const LAST_PUSH = "/__daymark__/last-push";
const STATIC = `daymark-static-${VERSION}`;
const META = `daymark-meta-${VERSION}`;
const PRIVATE_PREFIX = `daymark-private-${VERSION}-`;
const LEASE_KEY = "/__daymark__/workspace-lease";
const OFFLINE = "/offline";
const SESSION = "/api/workspace/offline-session";
const SCOPE = "X-Daymark-Workspace";
const MAX_LEASE_MS = 24 * 60 * 60 * 1000;
const PUBLIC = [OFFLINE, "/manifest.webmanifest", "/favicon.ico", "/apple-touch-icon.png", "/icons/icon-192.png", "/icons/icon-512.png"];
const PAGES = new Set([
  "/app", "/app/today", "/app/grid", "/app/analytics", "/app/habits", "/app/finance",
  "/app/finance/accounts", "/app/finance/budgets", "/app/finance/debts", "/app/finance/goals",
  "/app/finance/reports", "/app/finance/transactions",
]);
const API_READS = new Set([
  "/api/workspace/bootstrap", "/api/workspace/logs", "/api/workspace/analytics", "/api/workspace/finance/bootstrap",
]);
const USER_ID = /^[A-Za-z0-9_-]{1,128}$/;
const isPage = (path) => PAGES.has(path) || /^\/app\/habits\/[A-Za-z0-9_-]{1,128}$/.test(path);
const isRead = (path) => API_READS.has(path) || /^\/api\/workspace\/snapshots\/\d{4}-(0[1-9]|1[0-2])$/.test(path);
const isPublicAsset = (path) => PUBLIC.includes(path) || /^\/icons\/[A-Za-z0-9._-]+\.(png|svg|ico|webp)$/.test(path);
// Dev servers reuse chunk URLs across edits while the contents change, so
// Next chunks must never be served cache-first. Cache them only as an offline
// fallback; the network is always authoritative.
const isNextAsset = (path) => path.startsWith("/_next/static/");
const cacheName = (userId) => PRIVATE_PREFIX + encodeURIComponent(userId);
const logKey = (log) => `${log.date}_${log.habitId}_${log.occurrence ?? 1}`;
const isCachedLog = (log, month) => Boolean(
  log && typeof log === "object" &&
  typeof log.habitId === "string" && log.habitId &&
  typeof log.date === "string" && log.date.startsWith(`${month}-`) &&
  (log.occurrence === undefined || (Number.isInteger(log.occurrence) && log.occurrence > 0)) &&
  (log.status === 0 || log.status === 0.5 || log.status === 1) &&
  typeof log.updatedAt === "string"
);

let generation = 0;
let workspaceChanges = Promise.resolve();
const clientScopes = new Map();

function withWorkspaceLock(task) {
  const result = workspaceChanges.then(task);
  workspaceChanges = result.catch(() => undefined);
  return result;
}

async function lease() {
  const cache = await caches.open(META);
  const response = await cache.match(LEASE_KEY);
  const saved = response ? await response.json() : null;
  return saved && USER_ID.test(saved.userId) && saved.expiresAt > Date.now() ? saved : null;
}

async function clearWorkspace() {
  generation += 1;
  await caches.delete(META);
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(PRIVATE_PREFIX)).map((key) => caches.delete(key)));
}

function jsonOffline() {
  return Response.json({ error: { code: "OFFLINE", message: "Reconnect to load data not saved on this device." } }, {
    status: 503,
    headers: { "Cache-Control": "no-store", "X-Daymark-Offline": "1" },
  });
}

function canStore(response, type) {
  return response.type === "basic" && response.status === 200 && !response.redirected &&
    (!type || (response.headers.get("Content-Type") || "").includes(type));
}

function cacheCopy(response, offline = false) {
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  headers.delete("Set-Cookie2");
  if (offline) headers.set("X-Daymark-Offline", "1");
  // The stream was already decoded by fetch. Vary is handled by explicit
  // document/API keys and the server-verified workspace scope.
  headers.delete("Content-Encoding");
  headers.delete("Content-Length");
  headers.delete("Vary");
  return new Response(response.body, { status: response.status, headers });
}

async function savePrivate(userId, observedGeneration, key, response) {
  await withWorkspaceLock(async () => {
    if (observedGeneration !== generation || (await lease())?.userId !== userId) return;
    const cache = await caches.open(cacheName(userId));
    await cache.put(key, cacheCopy(response));
  });
}

async function readPrivate(userId, key) {
  return withWorkspaceLock(async () => {
    if (!userId || (await lease())?.userId !== userId) return undefined;
    return (await caches.open(cacheName(userId))).match(key);
  });
}

async function updateCachedLogs({ userId, month, logs }) {
  if (
    !USER_ID.test(userId) ||
    typeof month !== "string" ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    !Array.isArray(logs)
  ) return;
  const incoming = logs.slice(0, 10_000).filter((log) => isCachedLog(log, month));
  if (!incoming.length) return;
  const key = `/api/workspace/logs?month=${month}`;
  await withWorkspaceLock(async () => {
    if ((await lease())?.userId !== userId) return;
    const cache = await caches.open(cacheName(userId));
    const cached = await cache.match(key);
    // Never create a partial month cache from an upsert response alone.
    if (!cached) return;
    let payload;
    try { payload = await cached.json(); } catch { return; }
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.logs)) return;
    const byKey = new Map();
    for (const log of payload.logs) {
      if (isCachedLog(log, month)) byKey.set(logKey(log), log);
    }
    for (const log of incoming) byKey.set(logKey(log), log);
    const headers = new Headers(cached.headers);
    headers.set("Content-Type", "application/json");
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    const updated = new Response(JSON.stringify({ ...payload, logs: [...byKey.values()] }), { status: 200, headers });
    await cache.put(key, updated);
  });
}

async function warmAsset(path) {
  const cache = await caches.open(STATIC);
  if (await cache.match(path)) return;
  const response = await fetch(path);
  if (canStore(response)) await cache.put(path, response);
}

async function warmDocument(path, userId, observedGeneration) {
  const response = await fetch(path, {
    cache: "no-store", credentials: "same-origin", redirect: "error",
    headers: { "X-Daymark-Offline-Prepare": "1" },
  });
  if (!canStore(response, "text/html") || response.headers.get(SCOPE) !== userId) return;

  // The first document (or a route visited via Next Link) may have loaded its
  // assets before this worker controlled the page. Save the document and the
  // same-origin Next assets it declares, never arbitrary URLs from its body.
  const html = await response.clone().text();
  const assets = new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"<>]+)"/g)]
    .map((match) => match[1].replaceAll("&amp;", "&")));
  await Promise.allSettled([...assets].map(warmAsset));
  await savePrivate(userId, observedGeneration, path, response);
}

async function prepareWorkspace(source, { userId, pathname, reads }) {
  if (!USER_ID.test(userId) || typeof pathname !== "string") return;
  const started = generation;
  let response;
  try {
    response = await fetch(SESSION, { cache: "no-store", credentials: "same-origin", redirect: "error" });
  } catch {
    // A cached document can hydrate while offline, but it cannot extend the lease.
    if (started === generation && (await lease())?.userId === userId) clientScopes.set(source.id, userId);
    return;
  }
  if (response.status >= 500) return;
  const authenticated = response.ok ? response.headers.get(SCOPE) : null;
  const expiry = authenticated ? (await response.json()).expiresAt : 0;
  const observedGeneration = await withWorkspaceLock(async () => {
    if (started !== generation) return null; // sign-out or account change won the race
    const previous = await lease();
    if (!authenticated || authenticated !== userId || !Number.isFinite(expiry) || expiry <= Date.now()) {
      // A stale tab can't clear the other account's freshly authorised cache.
      if (!authenticated || previous?.userId === userId) await clearWorkspace();
      return null;
    }
    if (previous?.userId !== userId) await clearWorkspace();
    const meta = await caches.open(META);
    await meta.put(LEASE_KEY, Response.json({ userId, expiresAt: Math.min(expiry, Date.now() + MAX_LEASE_MS) }));
    clientScopes.set(source.id, userId);
    return generation;
  });
  if (observedGeneration === null) return;

  const tasks = [];
  if (isPage(pathname)) tasks.push(warmDocument(pathname, userId, observedGeneration));
  // Refill already-mounted data if it was requested before the worker gained
  // control. Only this fixed list of GET endpoints is eligible.
  for (const read of Array.isArray(reads) ? reads.slice(0, 6) : []) {
    if (typeof read !== "string" || !read.startsWith("/api/workspace/")) continue;
    const url = new URL(read, self.location.origin);
    if (url.origin !== self.location.origin || !isRead(url.pathname)) continue;
    tasks.push((async () => {
      const data = await fetch(url, { cache: "no-store", credentials: "same-origin", headers: { [SCOPE]: userId } });
      if (canStore(data, "application/json") && data.headers.get(SCOPE) === userId) {
        await savePrivate(userId, observedGeneration, url.pathname + url.search, data);
      }
    })());
  }
  await Promise.allSettled(tasks);
}

async function handleNavigation(event, url) {
  try {
    return await fetch(event.request);
  } catch {
    const current = await lease();
    const initiator = clientScopes.get(event.clientId);
    if (current && (!initiator || initiator === current.userId) && isPage(url.pathname) && !url.search) {
      const cached = await readPrivate(current.userId, url.pathname);
      if (cached) {
        if (event.resultingClientId) clientScopes.set(event.resultingClientId, current.userId);
        return cacheCopy(cached, true);
      }
    }
    return (await caches.open(STATIC)).match(OFFLINE)
      .then((response) => response || new Response("ETHOS is offline. Reconnect to open this page.", { status: 503 }));
  }
}

async function handleRead(request, url) {
  const expected = request.headers.get(SCOPE);
  const key = url.pathname + url.search;
  const started = generation;
  let response;
  try {
    response = await fetch(request);
  } catch {
    const cached = await readPrivate(expected, key);
    return cached ? cacheCopy(cached, true) : jsonOffline();
  }
  if (expected && response.headers.get(SCOPE) === expected && canStore(response, "application/json")) {
    // A storage failure must not turn a successful online read into an error.
    await savePrivate(expected, started, key, response.clone()).catch(() => undefined);
  }
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    await Promise.allSettled(PUBLIC.map(warmAsset));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key === "project365-public-v1" || (
      /^daymark-(?:static|public|meta|private)-v\d+(?:$|-)/.test(key) &&
      key !== STATIC && key !== META && !key.startsWith(PRIVATE_PREFIX)
    )).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  const source = event.source;
  if (source?.type !== "window" || new URL(source.url).origin !== self.location.origin) return;
  if (event.data?.type === "DAYMARK_CLEAR_WORKSPACE") {
    event.waitUntil(withWorkspaceLock(clearWorkspace).then(() => event.ports[0]?.postMessage(true)));
  } else if (event.data?.type === "DAYMARK_PREPARE_WORKSPACE" && /^\/app(?:\/|$)/.test(new URL(source.url).pathname)) {
    event.waitUntil(prepareWorkspace(source, event.data).catch(() => undefined));
  } else if (event.data?.type === "DAYMARK_UPDATE_LOGS" && /^\/app(?:\/|$)/.test(new URL(source.url).pathname)) {
    event.waitUntil(updateCachedLogs(event.data).catch(() => undefined));
  } else if (event.data?.type === "DAYMARK_SW_INFO") {
    event.ports[0]?.postMessage({ build: BUILD, pushHandler: true });
  } else if (event.data?.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil((async () => {
    // Receipt marker so the app can prove the push actually reached this device.
    try {
      const debug = await caches.open(DEBUG);
      await debug.put(LAST_PUSH, Response.json({
        at: Date.now(),
        build: BUILD,
        title: data.title ?? null,
        body: data.body ?? null,
      }));
    } catch {
      // Diagnostics must never block delivery.
    }
    const title = data.title ?? "ETHOS reminder";
    const options = {
      body: data.body ?? "Your habit is due now. Open ETHOS for the nudge.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-notification.png",
      vibrate: [200, 100, 200],
      tag: "daymark-reminder",
      renotify: true,
      data: { url: data.data?.url ?? "/app/today" },
    };
    try {
      await self.registration.showNotification(title, options);
    } catch {
      // Safari/older engines may reject individual options; retry without them.
      const safe = { ...options };
      delete safe.renotify;
      try {
        await self.registration.showNotification(title, safe);
      } catch {
        // Nothing else we can do; the receipt marker still records the push.
      }
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/app/today", self.location.origin).pathname;
  event.waitUntil(self.clients.openWindow({ url }));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || /%2f|%5c/i.test(url.pathname)) return;
  const path = url.pathname;

  if (isNextAsset(path)) {
    // Network-first for compiled chunks. A cached chunk from an earlier build
    // can import modules that no longer exist (e.g. a removed dependency),
    // which fails at module evaluation with "module factory is not available".
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      try {
        const response = await fetch(request);
        if (canStore(response)) await cache.put(request, response.clone()).catch(() => undefined);
        return response;
      } catch {
        const cached = await cache.match(request);
        if (cached) return cached;
        throw new Error("No cached Next asset available while offline.");
      }
    })());
  } else if (isPublicAsset(path)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (canStore(response)) await cache.put(request, response.clone()).catch(() => undefined);
      return response;
    })());
  } else if (isRead(path)) {
    event.respondWith(handleRead(request, url));
  } else if (request.mode === "navigate" && /^\/app(?:\/|$)/.test(path)) {
    event.respondWith(handleNavigation(event, url));
  }
});
