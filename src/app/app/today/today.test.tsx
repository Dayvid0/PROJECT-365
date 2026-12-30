// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { WorkspaceQueryProvider } from "@/components/providers/query-provider";
import { getBrowserQueryClient } from "@/lib/query/query-client";
import TodayPage from "./page";

const userId = "today-test";

afterEach(() => {
  cleanup();
  getBrowserQueryClient().clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Today date navigation", () => {
  it("stops Next day at today in the account timezone", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      if (path === "/api/workspace/bootstrap") {
        return Response.json({
          user: { timezone: "UTC", weekStartsOn: 1 },
          habits: [],
          schedules: [],
          exceptions: [],
        });
      }
      if (path.startsWith("/api/workspace/logs?")) return Response.json({ logs: [] });
      if (path.startsWith("/api/workspace/overview?")) return Response.json({});
      if (path.startsWith("/api/quotes/today?")) {
        return Response.json({
          quote: {
            id: 1,
            text: "Test quote",
            author: "Author",
            tags: [],
            date: "2026-12-30",
            surface: "today",
            attribution: "Attribution",
            attributionUrl: "https://example.test",
            license: "Test",
            source: "Test",
          },
        });
      }
      if (path === "/api/quotes/favorites") return Response.json({ quotes: [] });
      return Response.json({});
    }));

    render(
      <WorkspaceProvider userId={userId}>
        <WorkspaceQueryProvider><TodayPage /></WorkspaceQueryProvider>
      </WorkspaceProvider>
    );

    const nextButtons = await screen.findAllByRole("button", { name: "Next day" });
    expect(nextButtons.length).toBeGreaterThan(0);
    for (const button of nextButtons) expect(button).toBeDisabled();

    fireEvent.click(screen.getAllByRole("button", { name: "Previous day" })[0]!);
    await waitFor(() => {
      for (const button of screen.getAllByRole("button", { name: "Next day" })) {
        expect(button).toBeEnabled();
      }
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Next day" })[0]!);
    await waitFor(() => {
      for (const button of screen.getAllByRole("button", { name: "Next day" })) {
        expect(button).toBeDisabled();
      }
    });
  });
});
