import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import type { HabitLog } from "@/domain/types";

const META = "daymark-meta-v9";
const PRIVATE_PREFIX = "daymark-private-v9-";
const LEASE_KEY = "/__daymark__/workspace-lease";

function createWorkerHarness() {
  const stores = new Map<string, Map<string, Response>>();
  const cache = (name: string) => {
    let store = stores.get(name);
    if (!store) {
      store = new Map<string, Response>();
      stores.set(name, store);
    }
    return {
      async match(key: string) {
        const response = store.get(key);
        return response ? response.clone() : undefined;
      },
      async put(key: string, response: Response) {
        store.set(key, response.clone());
      },
    };
  };
  const caches = {
    open: async (name: string) => cache(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    location: new URL("https://ethos.test/sw.js"),
    addEventListener(type: string, handler: (event: unknown) => void) {
      listeners.set(type, handler);
    },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
  };
  const context = {
    self,
    caches,
    Response,
    Headers,
    URL,
    console,
    fetch: async () => { throw new Error("Unexpected network fetch in service-worker test."); },
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(readFileSync(path.resolve("public/sw.js"), "utf8"), context);

  const privateKey = (userId: string) => `${PRIVATE_PREFIX}${encodeURIComponent(userId)}`;
  const logsKey = (month: string) => `/api/workspace/logs?month=${month}`;

  async function putLease(userId: string) {
    await (await cache(META)).put(LEASE_KEY, Response.json({ userId, expiresAt: Date.now() + 60_000 }));
  }

  async function putCachedLogs(userId: string, month: string, logs: HabitLog[]) {
    await (await cache(privateKey(userId))).put(logsKey(month), Response.json({ logs }, {
      headers: { "Content-Type": "application/json", "X-Daymark-Workspace": userId },
    }));
  }

  async function sendMessage(data: unknown, sourceUrl = "https://ethos.test/app/grid") {
    let work: Promise<unknown> | undefined;
    listeners.get("message")?.({
      data,
      source: { type: "window", url: sourceUrl },
      waitUntil(promise: Promise<unknown>) { work = promise; },
      ports: [],
    });
    await work;
  }

  async function readCachedLogs(userId: string, month: string) {
    const response = stores.get(privateKey(userId))?.get(logsKey(month));
    return response ? response.json() as Promise<{ logs: HabitLog[] }> : undefined;
  }

  return { sendMessage, putLease, putCachedLogs, readCachedLogs, stores };
}

const month = "2026-12";
const existingLog: HabitLog = {
  habitId: "walk",
  date: "2026-12-07",
  occurrence: 1,
  status: 0,
  updatedAt: "2026-12-07T08:00:00.000Z",
  version: 1,
};
const otherLog: HabitLog = {
  habitId: "read",
  date: "2026-12-08",
  occurrence: 1,
  status: 1,
  updatedAt: "2026-12-08T08:00:00.000Z",
  version: 1,
};

describe("service worker logs cache updates", () => {
  it("merges server-confirmed rows into the cached month without losing other logs", async () => {
    const harness = createWorkerHarness();
    const userId = "grid-user";
    const confirmed: HabitLog = {
      ...existingLog,
      status: 1,
      note: "Saved",
      version: 2,
      updatedAt: "2026-12-07T09:00:00.000Z",
    };
    await harness.putLease(userId);
    await harness.putCachedLogs(userId, month, [existingLog, otherLog]);

    await harness.sendMessage({
      type: "DAYMARK_UPDATE_LOGS",
      userId,
      month,
      logs: [confirmed],
    });

    await expect(harness.readCachedLogs(userId, month)).resolves.toEqual({
      logs: [confirmed, otherLog],
    });
  });

  it("does not create a partial month cache when that month was never cached", async () => {
    const harness = createWorkerHarness();
    const userId = "grid-user";
    await harness.putLease(userId);

    await harness.sendMessage({
      type: "DAYMARK_UPDATE_LOGS",
      userId,
      month,
      logs: [existingLog],
    });

    await expect(harness.readCachedLogs(userId, month)).resolves.toBeUndefined();
  });

  it("ignores messages for a different workspace lease or non-app source", async () => {
    const harness = createWorkerHarness();
    await harness.putLease("grid-user");
    await harness.putCachedLogs("grid-user", month, [existingLog]);

    await harness.sendMessage({
      type: "DAYMARK_UPDATE_LOGS",
      userId: "other-user",
      month,
      logs: [{ ...existingLog, status: 1 }],
    });
    await harness.sendMessage({
      type: "DAYMARK_UPDATE_LOGS",
      userId: "grid-user",
      month,
      logs: [{ ...existingLog, status: 1 }],
    }, "https://ethos.test/login");

    await expect(harness.readCachedLogs("grid-user", month)).resolves.toEqual({ logs: [existingLog] });
  });
});
