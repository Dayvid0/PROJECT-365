import { describe, expect, it, vi } from "vitest";
import type { HabitLog } from "@/domain/types";
import { postUpdatedLogsToServiceWorker } from "./offline-log-cache";

const log = (date: string, habitId: string): HabitLog => ({
  habitId,
  date,
  occurrence: 1,
  status: 1,
  updatedAt: `${date}T09:00:00.000Z`,
});

describe("postUpdatedLogsToServiceWorker", () => {
  it("posts confirmed logs grouped by month to the controlling worker", async () => {
    const postMessage = vi.fn();
    const workers = {
      controller: { postMessage },
      getRegistration: vi.fn(),
    } as unknown as Pick<ServiceWorkerContainer, "controller" | "getRegistration">;

    await postUpdatedLogsToServiceWorker("user-1", [
      log("2026-12-05", "walk"),
      log("2026-11-30", "read"),
      log("2026-12-06", "read"),
    ], workers);

    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenCalledWith({
      type: "DAYMARK_UPDATE_LOGS",
      userId: "user-1",
      month: "2026-12",
      logs: [log("2026-12-05", "walk"), log("2026-12-06", "read")],
    });
    expect(postMessage).toHaveBeenCalledWith({
      type: "DAYMARK_UPDATE_LOGS",
      userId: "user-1",
      month: "2026-11",
      logs: [log("2026-11-30", "read")],
    });
  });

  it("uses the registration's active worker when the page is not yet controlled", async () => {
    const postMessage = vi.fn();
    const getRegistration = vi.fn(async () => ({ active: { postMessage } }));
    const workers = {
      controller: null,
      getRegistration,
    } as unknown as Pick<ServiceWorkerContainer, "controller" | "getRegistration">;

    await postUpdatedLogsToServiceWorker("user-1", [log("2026-12-05", "walk")], workers);

    expect(getRegistration).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: "DAYMARK_UPDATE_LOGS",
      userId: "user-1",
      month: "2026-12",
      logs: [log("2026-12-05", "walk")],
    });
  });

  it("does nothing when no worker or logs are available", async () => {
    const workers = {
      controller: null,
      getRegistration: vi.fn(async () => undefined),
    } as unknown as Pick<ServiceWorkerContainer, "controller" | "getRegistration">;

    await expect(postUpdatedLogsToServiceWorker("user-1", [], workers)).resolves.toBeUndefined();
    await expect(postUpdatedLogsToServiceWorker("user-1", [log("2026-12-05", "walk")], workers))
      .resolves.toBeUndefined();
  });
});
