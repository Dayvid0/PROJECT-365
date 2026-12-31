// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import {
  NEW_YEAR_CAMPAIGN_BANNER_COPY,
  newYearCampaignCopy,
  type NewYearCampaignResponse,
} from "@/domain/new-year-campaign";
import { NewYearWelcomeHost } from "./new-year-welcome-host";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const userId = "new-year-ui-user";

function campaign(
  overrides: Partial<NewYearCampaignResponse> = {}
): NewYearCampaignResponse {
  return {
    eligible: true,
    acknowledged: false,
    deferred: false,
    firstImpressionAt: "2027-01-01T09:00:00.000Z",
    copy: newYearCampaignCopy("2027-01-01"),
    ...overrides,
  };
}

function renderHost() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
  return render(
    <WorkspaceProvider userId={userId}>
      <QueryClientProvider client={client}>
        <NewYearWelcomeHost />
      </QueryClientProvider>
    </WorkspaceProvider>
  );
}

function stubFetch(
  initial: NewYearCampaignResponse,
  onRespond?: (choice: string) => NewYearCampaignResponse
) {
  const postBodies: unknown[] = [];
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/workspace/new-year-campaign/respond") {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      postBodies.push(body);
      const response = onRespond ? onRespond(body?.choice) : initial;
      return Response.json(response);
    }
    if (path === "/api/workspace/new-year-campaign") {
      return Response.json(initial);
    }
    throw new Error(`Unexpected fetch: ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, postBodies };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  push.mockReset();
});

describe("NewYearWelcomeHost", () => {
  it("renders the approved January welcome copy when eligible", async () => {
    stubFetch(campaign());
    renderHost();

    const dialog = await screen.findByRole("dialog", {
      name: "365 NEW OPPORTUNITIES.",
    });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Let's make 2027 intentional")).toBeInTheDocument();
    expect(screen.getByText("Maybe later")).toBeInTheDocument();
    expect(screen.getAllByText("One life to make yours.").length).toBeGreaterThan(0);
    expect(screen.getByText(/Welcome to 2027\./)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Let's make 2027 intentional" })
    ).toHaveFocus();
    expect(screen.queryByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).not.toBeInTheDocument();
  });

  it("renders the December 31 approaching-year copy when eligible", async () => {
    stubFetch(
      campaign({
        copy: newYearCampaignCopy("2026-12-31"),
        firstImpressionAt: "2026-12-31T09:00:00.000Z",
      })
    );
    renderHost();

    const dialog = await screen.findByRole("dialog", {
      name: "365 NEW OPPORTUNITIES.",
    });
    expect(dialog).toBeInTheDocument();
    expect(screen.getAllByText("2027 is almost here.").length).toBeGreaterThan(0);
    expect(screen.getByText(/Tomorrow, a new year begins\./)).toBeInTheDocument();
    expect(screen.queryByText(/Welcome to 2027\./)).not.toBeInTheDocument();
    expect(screen.getByText("Let's make 2027 intentional")).toBeInTheDocument();
    expect(screen.getByText("Maybe later")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Let's make 2027 intentional" })
    ).toHaveFocus();
  });

  it("renders the January welcome copy variant", async () => {
    stubFetch(
      campaign({
        copy: newYearCampaignCopy("2027-01-01"),
        firstImpressionAt: "2027-01-01T09:00:00.000Z",
      })
    );
    renderHost();

    await screen.findByRole("dialog", { name: "365 NEW OPPORTUNITIES." });
    expect(screen.getAllByText("One life to make yours.").length).toBeGreaterThan(0);
    expect(screen.getByText(/Welcome to 2027\./)).toBeInTheDocument();
    expect(screen.getByText(/ETHOS — Own your days\./)).toBeInTheDocument();
  });

  it("acknowledges on primary, closes, and navigates to /app/today", async () => {
    const { postBodies } = stubFetch(campaign(), () =>
      campaign({ acknowledged: true, deferred: false })
    );
    renderHost();

    const primary = await screen.findByRole("button", {
      name: "Let's make 2027 intentional",
    });
    fireEvent.click(primary);

    await waitFor(() =>
      expect(postBodies).toEqual([{ choice: "primary" }])
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/today"));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(screen.getByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).toBeInTheDocument();
  });

  it("defers on later, closes, and does not reopen in the same session", async () => {
    const { postBodies } = stubFetch(campaign(), () =>
      campaign({ acknowledged: false, deferred: true })
    );
    renderHost();

    fireEvent.click(await screen.findByRole("button", { name: "Maybe later" }));

    await waitFor(() => expect(postBodies).toEqual([{ choice: "later" }]));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).toBeInTheDocument();
  });

  it("does not show the modal for acknowledged or deferred users but shows the dismissible banner", async () => {
    stubFetch(campaign({ acknowledged: true, deferred: false }));
    const view = renderHost();

    expect(await screen.findByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss campaign banner" }));
    expect(screen.queryByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).not.toBeInTheDocument();
    view.unmount();

    cleanup();
    vi.unstubAllGlobals();
    stubFetch(campaign({ acknowledged: false, deferred: true }));
    renderHost();
    expect(await screen.findByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders nothing when the campaign is ineligible or expired", async () => {
    stubFetch(campaign({ eligible: false }));
    renderHost();

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText(NEW_YEAR_CAMPAIGN_BANNER_COPY)).not.toBeInTheDocument();
    expect(screen.queryByText("Let's make 2027 intentional")).not.toBeInTheDocument();
  });

  it("renders with reduced motion preferences and closes on Escape", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const { postBodies } = stubFetch(campaign(), () =>
      campaign({ deferred: true })
    );
    renderHost();

    const dialog = await screen.findByRole("dialog", {
      name: "365 NEW OPPORTUNITIES.",
    });
    fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => expect(postBodies).toEqual([{ choice: "later" }]));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });
});
