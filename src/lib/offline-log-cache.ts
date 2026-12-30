import type { HabitLog } from "@/domain/types";

/**
 * Ask the active service worker to merge server-confirmed check-ins into the
 * cached logs read for each month. This keeps offline grid/today reads fresh
 * without issuing another logs GET after every PUT.
 */
export async function postUpdatedLogsToServiceWorker(
  userId: string,
  logs: HabitLog[],
  workers?: Pick<ServiceWorkerContainer, "controller" | "getRegistration">
): Promise<void> {
  if (!logs.length) return;
  const container = workers ?? (
    typeof navigator !== "undefined" && "serviceWorker" in navigator
      ? navigator.serviceWorker
      : undefined
  );
  if (!container) return;

  try {
    const worker = container.controller ?? (await container.getRegistration())?.active;
    if (!worker) return;
    const byMonth = new Map<string, HabitLog[]>();
    for (const log of logs) {
      const month = log.date.slice(0, 7);
      const monthLogs = byMonth.get(month) ?? [];
      monthLogs.push(log);
      byMonth.set(month, monthLogs);
    }
    for (const [month, monthLogs] of byMonth) {
      worker.postMessage({ type: "DAYMARK_UPDATE_LOGS", userId, month, logs: monthLogs });
    }
  } catch {
    // The in-memory query cache is already updated; offline-cache sync is best-effort.
  }
}
