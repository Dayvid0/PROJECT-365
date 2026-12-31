// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import type { ResolveWalletResponse } from "@/domain/resolve";
import type { VaultResponse, VaultReward } from "@/domain/vault";
import { workspaceKeys } from "@/lib/query/query-keys";
import VaultPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/rewards/vault" }));

const VAULT_PATH = "/api/workspace/vault";
const WALLET_PATH = "/api/workspace/resolve/wallet";

const REWARDS: VaultReward[] = [
  {
    id: "vault_advanced_insights",
    slug: "advanced-insights",
    category: "insights",
    name: "Advanced Insights",
    description:
      "Go beyond the numbers. Discover deeper patterns in your habits, understand your consistency and gain a clearer picture of your personal progress.",
    details: "Unlock more powerful ways to understand your journey through ETHOS.",
    icon: "advanced-insights",
    availability: "coming_soon",
    resolvePrice: null,
    featureKey: null,
  },
  {
    id: "vault_ethos_ai",
    slug: "ethos-ai",
    category: "ai",
    name: "ETHOS AI",
    description:
      "Get a more personal perspective on your growth. Explore AI-powered progress reviews, guided reflection and recommendations informed by your activity.",
    details: "Intelligent support built around your own journey.",
    icon: "ethos-ai",
    availability: "coming_soon",
    resolvePrice: null,
    featureKey: null,
  },
  {
    id: "vault_exclusive_themes",
    slug: "exclusive-themes",
    category: "themes",
    name: "Exclusive Themes",
    description:
      "Make ETHOS your own with exclusive visual experiences, additional customisation and themes reserved for the rewards collection.",
    details: "Your workspace. Your identity.",
    icon: "exclusive-themes",
    availability: "coming_soon",
    resolvePrice: null,
    featureKey: null,
  },
  {
    id: "vault_exclusive_challenges",
    slug: "exclusive-challenges",
    category: "challenges",
    name: "Exclusive Challenges",
    description:
      "Take on structured challenges designed to help you pursue meaningful goals, develop consistency and explore new dimensions of personal growth.",
    details: "New challenges. New experiences. New opportunities to grow.",
    icon: "exclusive-challenges",
    availability: "coming_soon",
    resolvePrice: null,
    featureKey: null,
  },
];

function vaultResponse(): VaultResponse {
  return { rewards: REWARDS, count: REWARDS.length };
}

function walletResponse(availableBalance = 70): ResolveWalletResponse {
  return {
    summary: {
      availableBalance,
      lifetimeEarned: availableBalance,
      lifetimeSpent: 0,
      lifetimeReversed: 0,
    },
    activity: [],
    limit: 20,
    offset: 0,
    hasMore: false,
  };
}

function stubVaultFetch(
  options: {
    vault?: () => Response | Promise<Response>;
    wallet?: () => Response | Promise<Response>;
    requests?: Array<{ path: string; scope: string | null }>;
  } = {}
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      options.requests?.push({
        path,
        scope: new Headers(init?.headers).get(WORKSPACE_SCOPE_HEADER),
      });
      if (path.startsWith(WALLET_PATH)) {
        return options.wallet ? options.wallet() : Response.json(walletResponse());
      }
      if (path.startsWith(VAULT_PATH)) {
        return options.vault ? options.vault() : Response.json(vaultResponse());
      }
      return Response.json({ error: { code: "NOT_FOUND", message: "Not found." } }, { status: 404 });
    })
  );
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function renderPage(userId: string, client = newClient()) {
  return render(
    <WorkspaceProvider userId={userId}>
      <QueryClientProvider client={client}>
        <VaultPage />
      </QueryClientProvider>
    </WorkspaceProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the vault header, Resolve balance, four coming-soon cards and a link back to rewards", async () => {
  const requests: Array<{ path: string; scope: string | null }> = [];
  stubVaultFetch({ requests });
  const client = newClient();
  renderPage("vault-user", client);

  expect(await screen.findByRole("heading", { name: "ETHOS VAULT" })).toBeInTheDocument();
  expect(screen.getByText("Your consistency opens doors.")).toBeInTheDocument();
  expect(
    screen.getByText(
      "Explore exclusive experiences you can unlock with RESOLVE as they become available."
    )
  ).toBeInTheDocument();

  // The wallet hook supplies the real available balance.
  expect(await screen.findByText("70")).toBeInTheDocument();
  expect(screen.getByText("Available RESOLVE")).toBeInTheDocument();

  for (const reward of REWARDS) {
    expect(screen.getByRole("heading", { name: reward.name })).toBeInTheDocument();
    expect(screen.getByText(reward.description)).toBeInTheDocument();
  }
  expect(screen.getAllByText("Coming soon")).toHaveLength(4);
  expect(screen.getAllByText("Not available yet")).toHaveLength(4);

  const back = screen.getByRole("link", { name: /Back to Rewards/ });
  expect(back).toHaveAttribute("href", "/app/rewards");

  expect(requests).toContainEqual({
    path: VAULT_PATH,
    scope: "vault-user",
  });
  expect(requests).toContainEqual({
    path: `${WALLET_PATH}?limit=20&offset=0`,
    scope: "vault-user",
  });
  expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toContainEqual(
    workspaceKeys.vault("vault-user")
  );
});

it("expands and collapses reward details inline without offering redemption", async () => {
  stubVaultFetch();
  renderPage("vault-details");

  expect(await screen.findByRole("heading", { name: "Advanced Insights" })).toBeInTheDocument();
  expect(
    screen.queryByText("Unlock more powerful ways to understand your journey through ETHOS.")
  ).not.toBeInTheDocument();

  const viewButtons = screen.getAllByRole("button", { name: /View details/ });
  expect(viewButtons).toHaveLength(4);
  expect(viewButtons[0]).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(viewButtons[0]!);

  expect(
    await screen.findByText("Unlock more powerful ways to understand your journey through ETHOS.")
  ).toBeInTheDocument();
  expect(screen.getByText("This experience is coming soon and cannot be redeemed yet.")).toBeInTheDocument();
  const hideButton = screen.getByRole("button", { name: /Hide details/ });
  expect(hideButton).toHaveAttribute("aria-expanded", "true");

  // No redemption or purchase controls exist in the Vault.
  expect(screen.queryByRole("button", { name: /redeem|unlock|buy|purchase/i })).not.toBeInTheDocument();

  fireEvent.click(hideButton);
  expect(
    screen.queryByText("Unlock more powerful ways to understand your journey through ETHOS.")
  ).not.toBeInTheDocument();
});

it("shows a vault error with retry and recovers while keeping the wallet balance", async () => {
  let calls = 0;
  stubVaultFetch({
    vault: () => {
      calls += 1;
      if (calls === 1) {
        return Response.json(
          { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
          { status: 503 }
        );
      }
      return Response.json(vaultResponse());
    },
  });
  renderPage("vault-retry");

  expect(await screen.findByText("Could not load the ETHOS Vault.")).toBeInTheDocument();
  expect(await screen.findByText("70")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
  expect(await screen.findByRole("heading", { name: "ETHOS AI" })).toBeInTheDocument();
  expect(calls).toBe(2);
});

it("shows a loading state while the vault query is pending", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) =>
      path.startsWith(WALLET_PATH)
        ? Promise.resolve(Response.json(walletResponse()))
        : new Promise<Response>(() => undefined)
    )
  );
  renderPage("vault-loading");
  expect(screen.getByRole("status", { name: "Loading vault" })).toBeInTheDocument();
});
