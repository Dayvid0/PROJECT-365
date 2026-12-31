// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import type { AchievementsResponse } from "@/domain/achievements";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import type { ResolveWalletResponse } from "@/domain/resolve";
import { workspaceKeys } from "@/lib/query/query-keys";
import RewardsPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/rewards" }));

const ACHIEVEMENTS_PATH = "/api/workspace/achievements";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function achievementsResponse(
  overrides: Partial<AchievementsResponse> = {}
): AchievementsResponse {
  return {
    definitions: [
      {
        code: "first-mark",
        name: "First Mark",
        description: "You have started building consistency.",
        threshold: 5,
        icon: "first-mark",
        sortOrder: 1,
      },
      {
        code: "building-rhythm",
        name: "Building Rhythm",
        description: "Your repeated effort is becoming a pattern.",
        threshold: 10,
        icon: "building-rhythm",
        sortOrder: 2,
      },
    ],
    habits: [
      {
        habitId: "habit-1",
        habitName: "Morning pages",
        currentStreak: 4,
        personalBest: 9,
        totalSessions: 4,
        nextMilestone: {
          code: "first-mark",
          name: "First Mark",
          description: "You have started building consistency.",
          threshold: 5,
          icon: "first-mark",
          sortOrder: 1,
        },
        progress: { current: 4, target: 5 },
        earnedCodes: [],
      },
    ],
    achievements: [
      {
        id: "ach-row-1",
        userId: "rewards-activity",
        habitId: "habit-1",
        achievementCode: "first-mark",
        habitNameSnapshot: "Morning pages",
        earnedDate: "2026-12-05",
        earnedAt: "2026-12-05T09:00:00.000Z",
        streakAtAward: 5,
        ruleVersion: 1,
      },
    ],
    ...overrides,
  };
}

/** Routes the wallet and achievements reads to their own fixtures. */
function stubRewardsFetch(
  wallet: () => Response | Promise<Response>,
  achievements: () => Response | Promise<Response> = () =>
    Response.json(achievementsResponse())
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path.startsWith(ACHIEVEMENTS_PATH)) return achievements();
      return wallet();
    })
  );
}

function walletResponse(
  overrides: Partial<ResolveWalletResponse> = {}
): ResolveWalletResponse {
  return {
    summary: {
      availableBalance: 30,
      lifetimeEarned: 40,
      lifetimeSpent: 0,
      lifetimeReversed: 10,
    },
    activity: [
      {
        id: "tx-2",
        type: "earn",
        amount: 10,
        habitName: "Morning pages",
        habitDate: "2026-12-05",
        transactionDate: "2026-12-05T09:00:00.000Z",
        explanation: "Habit completed",
      },
      {
        id: "tx-1",
        type: "reversal",
        amount: -10,
        habitName: "Evening walk",
        habitDate: "2026-12-04",
        transactionDate: "2026-12-04T18:00:00.000Z",
        explanation: "Habit completion reversed",
      },
    ],
    limit: 20,
    offset: 0,
    hasMore: false,
    ...overrides,
  };
}

function renderPage(userId: string, client: QueryClient) {
  return render(
    <WorkspaceProvider userId={userId}>
      <QueryClientProvider client={client}>
        <RewardsPage />
      </QueryClientProvider>
    </WorkspaceProvider>
  );
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

it("shows a loading state while the wallet query is pending", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>(() => undefined))
  );
  const client = newClient();
  renderPage("rewards-loading", client);
  expect(screen.getByRole("status", { name: "Loading rewards" })).toBeInTheDocument();
});

it("shows an error with retry and recovers", async () => {
  let calls = 0;
  stubRewardsFetch(async () => {
    calls += 1;
    if (calls === 1) {
      return Response.json(
        { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
        { status: 503 }
      );
    }
    return Response.json(walletResponse());
  });
  const client = newClient();
  renderPage("rewards-retry", client);
  expect(await screen.findByText("Could not load rewards.")).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: /Retry/ })[0]!);
  expect(await screen.findByText("Morning pages")).toBeInTheDocument();
  expect(calls).toBe(2);
});

it("shows the empty state when there is no RESOLVE activity", async () => {
  stubRewardsFetch(async () =>
    Response.json(
      walletResponse({
        summary: {
          availableBalance: 0,
          lifetimeEarned: 0,
          lifetimeSpent: 0,
          lifetimeReversed: 0,
        },
        activity: [],
      })
    )
  );
  const client = newClient();
  renderPage("rewards-empty", client);
  expect(await screen.findByText("No RESOLVE activity yet")).toBeInTheDocument();
  expect(screen.getByText("Available RESOLVE")).toBeInTheDocument();
  expect(screen.getByText("Collecting RESOLVE")).toBeInTheDocument();
});

it("renders balance, lifetime progress and signed activity", async () => {
  stubRewardsFetch(async () => Response.json(walletResponse()));
  const client = newClient();
  renderPage("rewards-activity", client);

  expect(await screen.findByText("Morning pages")).toBeInTheDocument();
  expect(screen.getByText("Evening walk")).toBeInTheDocument();
  expect(screen.getByText("Habit completed")).toBeInTheDocument();
  expect(screen.getByText("Habit completion reversed")).toBeInTheDocument();
  expect(screen.getByText("+10")).toBeInTheDocument();
  expect(screen.getByText("-10")).toBeInTheDocument();
  expect(screen.getByText("Earned")).toBeInTheDocument();
  expect(screen.getAllByText("Reversed").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("Spending RESOLVE is not available yet.")).toBeInTheDocument();
  expect(screen.getByText("No more history.")).toBeInTheDocument();
  expect(screen.getByText("30")).toBeInTheDocument();
  expect(screen.getByText("40")).toBeInTheDocument();
});

it("switches wallet queries and cache keys when the workspace user changes", async () => {
  const requests: Array<{ path: string; scope: string | null }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const scope = new Headers(init?.headers).get(WORKSPACE_SCOPE_HEADER);
      requests.push({ path, scope });
      if (path.startsWith(ACHIEVEMENTS_PATH)) {
        return Response.json(achievementsResponse());
      }
      return Response.json(
        walletResponse({
          summary: {
            availableBalance: scope === "rewards-user-a" ? 10 : 20,
            lifetimeEarned: scope === "rewards-user-a" ? 10 : 20,
            lifetimeSpent: 0,
            lifetimeReversed: 0,
          },
          activity: [
            {
              id: `tx-${scope}`,
              type: "earn",
              amount: 10,
              habitName: scope === "rewards-user-a" ? "A habit" : "B habit",
              habitDate: "2026-12-05",
              transactionDate: "2026-12-05T09:00:00.000Z",
              explanation: "Habit completed",
            },
          ],
        })
      );
    })
  );
  const client = newClient();
  const view = renderPage("rewards-user-a", client);
  expect(await screen.findByText("A habit")).toBeInTheDocument();
  expect(requests).toContainEqual({
    path: "/api/workspace/resolve/wallet?limit=20&offset=0",
    scope: "rewards-user-a",
  });
  expect(requests).toContainEqual({
    path: ACHIEVEMENTS_PATH,
    scope: "rewards-user-a",
  });

  view.rerender(
    <WorkspaceProvider userId="rewards-user-b">
      <QueryClientProvider client={client}>
        <RewardsPage />
      </QueryClientProvider>
    </WorkspaceProvider>
  );
  expect(await screen.findByText("B habit")).toBeInTheDocument();
  await waitFor(() =>
    expect(requests.some((request) => request.scope === "rewards-user-b")).toBe(true)
  );
  const keys = client.getQueryCache().getAll().map((query) => query.queryKey);
  expect(keys).toContainEqual(workspaceKeys.resolveWallet("rewards-user-a", 20, 0));
  expect(keys).toContainEqual(workspaceKeys.resolveWallet("rewards-user-b", 20, 0));
  expect(keys).toContainEqual(workspaceKeys.achievements("rewards-user-a"));
  expect(keys).toContainEqual(workspaceKeys.achievements("rewards-user-b"));
});

it("renders habit streaks and the milestone sections", async () => {
  stubRewardsFetch(async () => Response.json(walletResponse()));
  const client = newClient();
  renderPage("rewards-activity", client);

  expect(await screen.findByRole("heading", { name: "Habit streaks" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Achievements" })).toBeInTheDocument();
  expect(screen.getAllByText("Morning pages").length).toBeGreaterThanOrEqual(1);
  // 4 sessions toward the 5-session First Mark milestone.
  expect(screen.getByText(/Next milestone: First Mark — 4 \/ 5 sessions/)).toBeInTheDocument();
  expect(screen.getByText("4 day streak · best 9")).toBeInTheDocument();
  expect(screen.getByText("Unlocked")).toBeInTheDocument();
  expect(screen.getByText("Locked · 10 sessions")).toBeInTheDocument();
  expect(screen.getByText(/Complete 10 scheduled habit days to unlock/)).toBeInTheDocument();
  expect(screen.getByText("Milestones are permanent and count fully completed scheduled habit days. They do not award RESOLVE.")).toBeInTheDocument();
});

it("shows empty streak guidance when there are no active habits", async () => {
  stubRewardsFetch(
    async () => Response.json(walletResponse()),
    async () => Response.json(achievementsResponse({ habits: [], achievements: [] }))
  );
  const client = newClient();
  renderPage("rewards-activity", client);

  expect(await screen.findByText("No streaks yet")).toBeInTheDocument();
  expect(screen.getByText("0 milestones earned")).toBeInTheDocument();
});

it("keeps the wallet sections when the achievements read fails", async () => {
  stubRewardsFetch(
    async () => Response.json(walletResponse()),
    async () =>
      Response.json(
        { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
        { status: 503 }
      )
  );
  const client = newClient();
  renderPage("rewards-activity", client);

  expect(await screen.findByText("Morning pages")).toBeInTheDocument();
  expect(await screen.findByText("Could not load streaks and achievements.")).toBeInTheDocument();
});
