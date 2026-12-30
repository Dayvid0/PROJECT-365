import { AsyncLocalStorage } from "node:async_hooks";

export interface TimedStep {
  name: string;
  ms: number;
}

export interface ServerTimingTrace {
  steps: TimedStep[];
  totalMs: number;
}

/** Async-local collector shared by the active request only. */
export interface TimingCollector {
  steps: TimedStep[];
}

const als = new AsyncLocalStorage<TimingCollector>();

/** Server-side opt-in gate; read at request time so tests can stub it. */
export function isServerTimingEnabled(): boolean {
  return process.env.DAYMARK_SERVER_TIMING === "true";
}

export function isTimingRequest(request: Request): boolean {
  return isServerTimingEnabled() && new URL(request.url).searchParams.get("timing") === "true";
}

export function createCollector(): TimingCollector {
  return { steps: [] };
}

export function getCollector(): TimingCollector | null {
  const store = als.getStore();
  return store ?? null;
}

/**
 * Opt-in server-side timing. Requires BOTH `DAYMARK_SERVER_TIMING=true` in the
 * server env (off by default) and `?timing=true` on the request. Without both
 * the handler is called with no async-local store, so `timed()` is a plain
 * pass-through and the response is untouched.
 */
export function runWithServerTiming(
  handler: (request: Request) => Promise<Response>
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (!isTimingRequest(request)) {
      return handler(request);
    }

    const collector = createCollector();

    const { response, totalMs } = await als.run(collector, async () => {
      const startedAt = performance.now();
      const handlerResponse = await handler(request);
      return { response: handlerResponse, totalMs: performance.now() - startedAt };
    });

    const trace: ServerTimingTrace = { steps: collector.steps, totalMs };

    response.headers.set("X-Workbench-Timing", JSON.stringify(trace));

    return response;
  };
}

export async function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const collector = als.getStore();
  if (!collector) {
    return fn();
  }

  const start = performance.now();
  try {
    return await fn();
  } finally {
    collector.steps.push({ name, ms: performance.now() - start });
  }
}
