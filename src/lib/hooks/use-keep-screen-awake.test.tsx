// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useKeepScreenAwake } from "./use-keep-screen-awake";

type ReleaseListener = () => void;

interface FakeSentinel {
  release: ReturnType<typeof vi.fn>;
  addEventListener: (type: "release", listener: ReleaseListener) => void;
  removeEventListener: (type: "release", listener: ReleaseListener) => void;
}

interface FakeSentinelEntry {
  sentinel: FakeSentinel;
  releaseListeners: Set<ReleaseListener>;
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    value: state,
    configurable: true,
  });
}

function installWakeLockMock() {
  const created: FakeSentinelEntry[] = [];
  const request = vi.fn(async () => {
    const releaseListeners = new Set<ReleaseListener>();
    const sentinel: FakeSentinel = {
      release: vi.fn(async () => {}),
      addEventListener: (_type: "release", listener: ReleaseListener) => {
        releaseListeners.add(listener);
      },
      removeEventListener: (_type: "release", listener: ReleaseListener) => {
        releaseListeners.delete(listener);
      },
    };
    created.push({ sentinel, releaseListeners });
    return sentinel;
  });
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  return { request, created };
}

function fireVisibilityChange() {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

describe("useKeepScreenAwake", () => {
  it("reports unsupported when the wake lock API is missing", () => {
    const { result } = renderHook(() => useKeepScreenAwake(false));
    expect(result.current.supported).toBe(false);
    expect(result.current.held).toBe(false);
  });

  it("does not request a lock when disabled", () => {
    const { request } = installWakeLockMock();
    const { result } = renderHook(() => useKeepScreenAwake(false));
    expect(result.current.supported).toBe(true);
    expect(result.current.held).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it("acquires the lock when enabled while visible", async () => {
    setVisibility("visible");
    const { request } = installWakeLockMock();
    const { result } = renderHook(() => useKeepScreenAwake(true));
    await waitFor(() => expect(result.current.held).toBe(true));
    expect(request).toHaveBeenCalledWith("screen");
  });

  it("keeps held false when the request rejects", async () => {
    setVisibility("visible");
    const request = vi.fn(async () => {
      throw new Error("wake lock denied");
    });
    Object.defineProperty(navigator, "wakeLock", {
      value: { request },
      configurable: true,
    });
    const { result } = renderHook(() => useKeepScreenAwake(true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.held).toBe(false);
  });

  it("releases the lock when the document becomes hidden", async () => {
    setVisibility("visible");
    const { created } = installWakeLockMock();
    const { result } = renderHook(() => useKeepScreenAwake(true));
    await waitFor(() => expect(result.current.held).toBe(true));
    expect(created).toHaveLength(1);
    setVisibility("hidden");
    fireVisibilityChange();
    await waitFor(() => expect(result.current.held).toBe(false));
    expect(created[0]?.sentinel.release).toHaveBeenCalled();
  });

  it("re-acquires the lock when the document becomes visible again", async () => {
    setVisibility("visible");
    const { request, created } = installWakeLockMock();
    const { result } = renderHook(() => useKeepScreenAwake(true));
    await waitFor(() => expect(result.current.held).toBe(true));
    setVisibility("hidden");
    fireVisibilityChange();
    await waitFor(() => expect(result.current.held).toBe(false));
    expect(created).toHaveLength(1);
    setVisibility("visible");
    fireVisibilityChange();
    await waitFor(() => expect(result.current.held).toBe(true));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("clears held when the sentinel fires its release event", async () => {
    setVisibility("visible");
    const { created } = installWakeLockMock();
    const { result } = renderHook(() => useKeepScreenAwake(true));
    await waitFor(() => expect(result.current.held).toBe(true));
    expect(created).toHaveLength(1);
    act(() => {
      created[0]?.releaseListeners.forEach((listener) => listener());
    });
    await waitFor(() => expect(result.current.held).toBe(false));
  });

  it("releases the lock when enabled flips to false", async () => {
    setVisibility("visible");
    const { created } = installWakeLockMock();
    const { result, rerender } = renderHook(
      ({ enabled }) => useKeepScreenAwake(enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(result.current.held).toBe(true));
    rerender({ enabled: false });
    await waitFor(() => expect(result.current.held).toBe(false));
    expect(created[0]?.sentinel.release).toHaveBeenCalled();
  });
});
