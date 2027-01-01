// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { summarizeRewards } from "@/domain/account-analytics";
import { usageWindow } from "@/domain/platform-analytics";
import { buildGrowthSeries, OWNER_KPI_DEFINITIONS } from "@/domain/owner-console";
import { PERK_CATALOGUE } from "@/domain/perks";
import type { OwnerConsoleProfile } from "@/server/platform-usage/owner-profile";
import type { PerkGrantView } from "@/server/dal/perks-repository";
import type { ownerPerkDto } from "@/server/http/owner-perk-dto";
import { AccountProfile } from "../account-profile";
import { GrantPerkButton, PerkRevokeButton } from "../grant-perk-dialog";
import { OwnerShell } from "../owner-shell";
import { OwnerOverview } from "../owner-overview";
import { OwnerUsersTable } from "../owner-users-table";
import { PlatformUsage } from "../platform-usage";
import OwnerPerksPage from "@/app/usage-dashboard/perks/page";
import OwnerAccountProfilePage from "@/app/usage-dashboard/users/[id]/page";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/server/dal/auth-guard", () => ({ requirePlatformOwner: async () => ({ user: { name: "Sam Lee" } }) }));
vi.mock("@/server/platform-usage/console-users", () => ({ loadConsoleUsers: vi.fn() }));
const loadProfile = vi.hoisted(() => vi.fn());
vi.mock("@/server/platform-usage/owner-profile", () => ({ loadOwnerConsoleProfile: loadProfile }));
vi.mock("@/server/platform-usage/account-ref", () => ({ encodeAccountRef: () => "acct_opaque" }));
const { countGrants, listGrants } = vi.hoisted(() => ({
  countGrants: vi.fn(() => ({ total: 103, active: 101, expired: 1, revoked: 1 })),
  listGrants: vi.fn(),
}));
vi.mock("@/server/dal/perks-repository", () => ({
  countPerkGrants: countGrants,
  listPerkGrants: listGrants,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  refresh.mockClear();
});

const day = "2026-10-01";
const profile: OwnerConsoleProfile = {
  userId: "private-id", name: "Robin", email: "robin@example.test", image: null,
  createdAt: day, timezone: "UTC", signupWeek: day, status: "new", totalLogins: 1,
  firstHabitOn: null, firstValidCheckInOn: null, lastActiveOn: null,
  return7: { day: null, status: "not_started" }, return30: { day: null, status: "not_started" },
  streak: 1, completed30d: 3, planned30d: 4, consistency30d: 0.75, resolveBalance: 5,
  habits: [], achievements: [], perks: [], activePerks: [], activity: [],
  followThrough: {
    weeks: [], archivedHabitsExcluded: 1, habitsIncluded: 0,
    totals: { completed: 0, planned: 0, partial: 0, missed: 0, pending: 0, rate: null },
  },
  rewards: summarizeRewards({
    startDay: day, endDay: day, achievements: [], transactions: [{ day, kind: "adjustment", amount: 5 }],
  }),
};

function showProfile(tab: string, data = profile) {
  return render(
    <OwnerShell active="users">
      <AccountProfile result={{ state: "ready", data }} accountRef="acct_opaque" tab={tab} />
    </OwnerShell>
  );
}

it("offers a first grant, falls back to Overview and keeps one owner rail", () => {
  const { container } = showProfile("unknown");
  expect(screen.queryAllByRole("button", { name: "Grant Perk" })).toHaveLength(1);
  expect(screen.getAllByRole("complementary")).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "Robin", level: 1 })).toBeTruthy();
  expect(screen.getByText("No active perks.")).toBeTruthy();
  expect(screen.queryByRole("img", { name: "Premium" })).toBeNull();
  expect(screen.getByText("1 archived habit excluded from follow-through.")).toBeTruthy();
  expect(screen.getByText(/3 of 4 planned/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Rewards" }).getAttribute("href"))
    .toBe("/usage-dashboard/users/acct_opaque?tab=rewards");
  expect(container.innerHTML).not.toContain(profile.userId);
});

it("uses authoritative states for history and only offers revocation on active grants", () => {
  const grants = (["active", "active", "expired", "revoked"] as const).map((state, index): PerkGrantView => ({
    id: String(index), state, perkKey: "premium_access", perkKind: "premium", label: "Premium Access",
    userId: profile.userId, description: "", grantedBy: "owner", grantedAt: day, reason: null,
    expiresAt: state === "expired" ? day : null, revokedAt: state === "revoked" ? day : null,
    revokeReason: null, revokedBy: null, resolveAmount: null, resolveTxId: null,
  }));
  showProfile("overview", { ...profile, perks: grants, activePerks: grants.slice(0, 2) });
  expect(screen.getByRole("img", { name: "Premium" })).toBeTruthy();
  expect(screen.queryAllByRole("button", { name: "Grant Perk" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: /Revoke/ })).toHaveLength(2);
  expect(screen.getByText(/^expired$/i)).toBeTruthy();
  expect(screen.getByText(/^revoked$/i)).toBeTruthy();
});

it("requests the bounded recent feed only on the Activity tab", async () => {
  const activity = Array.from({ length: 5 }, (_, i) => ({
    kind: "task", date: day, at: null, label: `Event ${i + 1}`, detail: null,
  }));
  loadProfile.mockResolvedValue({ state: "ready", data: { ...profile, activity } });
  const page = (tab?: string) => OwnerAccountProfilePage({
    params: Promise.resolve({ id: "acct_opaque" }), searchParams: Promise.resolve({ tab }),
  });
  const view = render(await page());
  expect(screen.getByRole("link", { name: "View recent activity" }).getAttribute("href"))
    .toBe("/usage-dashboard/users/acct_opaque?tab=activity");
  expect(screen.queryByText("Event 5")).toBeNull();
  view.rerender(await page("activity"));
  expect(screen.getByText(/up to 15 of the latest events/)).toBeTruthy();
  expect(screen.getByText("Event 5")).toBeTruthy();
  await page("rewards");
  await page("invalid");
  expect(loadProfile.mock.calls).toEqual([
    ["acct_opaque"], ["acct_opaque", "recent"], ["acct_opaque"], ["acct_opaque"],
  ]);
});

it("keeps earned rewards, signed transaction type and grant access on the Rewards tab", () => {
  showProfile("rewards");
  expect(screen.queryByRole("cell", { name: "Adjustment" })).toBeTruthy();
  expect(screen.getByText("+5")).toBeTruthy();
  expect(screen.getByText(profile.rewards.spending.note, { exact: false })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Grant Perk" })).toBeTruthy();
});

it("keeps state filters and global counts beyond the first 100 grants", async () => {
  listGrants.mockResolvedValueOnce([{
    userName: "Robin", userEmail: profile.email, userId: profile.userId, id: "grant",
    state: "active", perkKind: "feature", label: "Advanced Insights", grantedAt: day,
  }]);
  const { container } = render(await OwnerPerksPage({
    searchParams: Promise.resolve({ state: "active", page: "2" }),
  }));
  const { at } = listGrants.mock.calls[0]![0];
  expect(at).toBeInstanceOf(Date);
  expect(countGrants).toHaveBeenCalledWith({ at });
  expect(listGrants).toHaveBeenCalledWith({ at, state: "active", offset: 100, limit: 100 });
  expect(screen.getByRole("link", { name: "Previous" }).getAttribute("href"))
    .toBe("/usage-dashboard/perks?state=active");
  expect(screen.getByRole("link", { name: "Active 101" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "All 103" }).getAttribute("href"))
    .toBe("/usage-dashboard/perks");
  expect(screen.getByRole("link", { name: "Expired 1" }).getAttribute("href"))
    .toBe("/usage-dashboard/perks?state=expired");
  expect(screen.getByRole("link", { name: "Revoked 1" }).getAttribute("href"))
    .toBe("/usage-dashboard/perks?state=revoked");
  expect(screen.getByRole("link", { name: "Robin" }).getAttribute("href"))
    .toBe("/usage-dashboard/users/acct_opaque");
  expect(container.innerHTML).not.toContain(profile.userId);
});

it("keeps monthly metrics separate from populated 90-day follow-through", () => {
  const totals = { ...profile.followThrough.totals, completed: 5, planned: 10, missed: 5, rate: 0.5 };
  showProfile("progress", {
    ...profile,
    followThrough: { ...profile.followThrough, weeks: [{ weekStart: day, ...totals }], totals },
  });
  expect(screen.getByText("75%")).toBeTruthy();
  expect(screen.getByText(/5 of 10 planned opportunities completed · 50%/)).toBeTruthy();
  expect(screen.getByText("1 archived habit excluded from follow-through.")).toBeTruthy();
  expect(screen.queryByText(/No scheduled habit/)).toBeNull();
});

it("keeps report navigation and directory paging inside Insights", () => {
  const unavailable = { state: "unavailable" } as const;
  render(
    <OwnerShell active="insights">
      <PlatformUsage
        window={usageWindow("7", day, Date.parse(day))!} report={unavailable}
        accountStats={unavailable} errorStats={unavailable} activationFunnel={unavailable}
        signupCohorts={unavailable} followThrough={unavailable} rewards={unavailable}
        directory={{ state: "ready", page: 1, pages: 2, total: 26,
          accounts: [{ name: "Robin", signedUpOn: day, ref: "acct_opaque" }] }}
      />
    </OwnerShell>
  );
  expect(screen.getByRole("link", { name: "Older sign-ups" }).getAttribute("href"))
    .toBe(`/usage-dashboard/insights?range=7&through=${day}&usersPage=2#users`);
  expect(screen.getAllByRole("complementary")).toHaveLength(1);
  for (const link of within(screen.getByRole("navigation", { name: "Usage dashboard sections" })).getAllByRole("link")) {
    expect(document.querySelector(link.getAttribute("href")!)).toBeTruthy();
  }
});

it("renders signed-in identity, real growth, sign-up trends and directory actions", () => {
  const generatedAt = "2026-10-01T05:10:00Z";
  const growth = buildGrowthSeries([day, "2026-09-01"], new Date(generatedAt));
  render(<OwnerShell active="overview" ownerName="Sam Lee">
    <OwnerOverview ownerName="Sam Lee" data={{
      generatedAt, growth, definitions: OWNER_KPI_DEFINITIONS,
      kpis: {
        totalUsers: { value: 2, newLast30: 1, newPrev30: 1, delta: 0 },
        active30d: { value: 1, previous: 0, delta: null },
        streaks: { value: 0, weekAgo: 1, deltaCount: -1 },
        achievements: { value: 2, last30: 1 },
      },
      totals: { activeLast30: 1, premium: 0, highStreak: 0, newAccounts: 1 },
    }} />
  </OwnerShell>);
  expect(screen.getByRole("heading", { name: "Welcome back, Sam" })).toBeTruthy();
  expect(screen.getByText("SL")).toBeTruthy();
  expect(screen.getByText(/Last updated .*UTC/).getAttribute("datetime")).toBe(generatedAt);
  expect(screen.getByText("2 users")).toBeTruthy();
  expect(screen.getByText("0% sign-ups vs prior 30d")).toBeTruthy();
  expect(screen.getByText("No prior baseline")).toBeTruthy();
  expect(screen.getByText("-1 vs 7 days ago")).toBeTruthy();
  expect(screen.getByText("Added")).toBeTruthy();
  expect(screen.getByText(OWNER_KPI_DEFINITIONS.active30d)).toBeTruthy();
  expect(screen.getByRole("link", { name: "View Top Users" }).getAttribute("href")).toBe("/usage-dashboard/users?sort=streak");
  expect(screen.getByRole("search").getAttribute("action")).toBe("/usage-dashboard/users");
  expect(screen.getByRole("search").getAttribute("method")).toBe("get");
});

it("preserves search and sort on directory links and exposes keyboard-focusable account cards", () => {
  const { container } = render(<OwnerUsersTable result={{
    users: [{
      ...profile, ref: "acct_opaque", createdOn: day, streakSevenDaysAgo: 0,
      habitsActive: 0, habitsTotal: 0, achievements: 0, achievementsLast30d: 0,
      activeLast30: false, activePrev30: false, hasPremium: false,
    }],
    total: 23, allCount: 40, page: 2, pages: 3, pageSize: 10, q: "Rob & Co", sort: "name", filter: "new",
    counts: { all: 40, active: 17, new: 23, high_streak: 2, premium: 1 },
  }} />);
  expect(screen.getByRole("region", { name: "Registered accounts" }).tabIndex).toBe(0);
  expect(screen.getByText("Showing 11–11 of 23 users")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Page 2" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Page 1" }).getAttribute("href"))
    .toBe("/usage-dashboard/users?filter=new&sort=name&q=Rob+%26+Co");
  expect(Object.fromEntries(new FormData(screen.getByRole("search") as HTMLFormElement)))
    .toEqual({ q: "Rob & Co", filter: "new", sort: "name" });
  expect(screen.getByRole("link", { name: "Clear" }).getAttribute("href"))
    .toBe("/usage-dashboard/users?filter=new&sort=name");
  expect(screen.getByText("Registered")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Next" }).getAttribute("href"))
    .toBe("/usage-dashboard/users?filter=new&sort=name&q=Rob+%26+Co&page=3");
  expect(screen.getByRole("link", { name: "Active 17" }).getAttribute("href"))
    .toBe("/usage-dashboard/users?filter=active&sort=name&q=Rob+%26+Co");
  expect(screen.getByRole("link", { name: "View Robin" }).getAttribute("href"))
    .toBe("/usage-dashboard/users/acct_opaque");
  expect(container.innerHTML).not.toContain(profile.userId);
});

const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
const grantButton = () => within(screen.getByRole("dialog")).getByRole("button", { name: /^(Grant Perk|Retry Grant)$/ });
const submitGrant = () => fireEvent.click(grantButton());

type Receipt = ReturnType<typeof ownerPerkDto>;
const grantedAt = new Date(Date.now() - 60_000);
const afterDays = (days: number) => new Date(grantedAt.getTime() + days * 86_400_000).toISOString();

function receipt(perkKey = "premium_access", overrides: Partial<Receipt> = {}): Receipt {
  const perk = PERK_CATALOGUE.find((item) => item.key === perkKey)!;
  return {
    id: "ab".repeat(32), account: "acct_opaque", perkKey, perkKind: perk.kind,
    label: perk.label, description: perk.description, reason: null, resolveAmount: null,
    grantedAt: grantedAt.toISOString(), expiresAt: afterDays(30), state: "active",
    revokedAt: null, revokeReason: null, ...overrides,
  };
}

function created(grant: Receipt, replay = false) {
  return Response.json({ grant }, { status: 201, headers: replay ? { "Idempotent-Replay": "true" } : {} });
}

it("focuses the first radio, traps focus, supports Escape, X and Cancel, and restores focus", async () => {
  render(<GrantPerkButton accountRef="acct_opaque" />);
  const trigger = screen.getByRole("button", { name: "Grant Perk" });
  for (const dismiss of ["Escape", "Cancel", "Close"]) {
    fireEvent.click(trigger);
    const perk = radio("Premium Access");
    expect(document.activeElement === perk).toBe(true);
    expect(perk.checked).toBe(true);
    expect(radio("30 days").checked).toBe(true);
    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement === grantButton()).toBe(true);
    fireEvent.keyDown(grantButton(), { key: "Tab" });
    expect(document.activeElement === close).toBe(true);
    const durations = screen.getByRole("group", { name: "Access Duration" });
    expect(within(durations).getAllByRole("radio").map(o => o.getAttribute("value")))
      .toEqual(["7", "30", "90", "permanent"]);
    expect(screen.queryByRole("radio", { name: "AI Features" })).toBeNull();
    expect(screen.getByText("AI Features")).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
    if (dismiss === "Escape") fireEvent.keyDown(perk, { key: "Escape" });
    else fireEvent.click(screen.getByRole("button", { name: dismiss }));
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  }
});

it("validates RESOLVE and reuses a grant key only for retries of the same intent", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "RESOLVE_NOT_AVAILABLE", message: "Before launch." } }, { status: 409 }))
    .mockRejectedValueOnce(new Error("lost response"))
    .mockImplementation(async () => created(receipt("resolve_currency", { resolveAmount: 50, reason: "Thanks" })));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  const trigger = screen.getByText("Grant Perk");
  const submit = submitGrant;
  function selectResolve() {
    fireEvent.click(trigger);
    fireEvent.click(radio("Resolve Currency"));
    return screen.getByLabelText("RESOLVE amount");
  }
  const amount = selectResolve();
  for (const value of ["", "0", "1.5", "10001"]) {
    fireEvent.change(amount, { target: { value } });
    submit();
  }
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(amount, { target: { value: "50" } });
  submit();
  const launchMessage = await screen.findByText("Before launch.");
  expect(document.activeElement === launchMessage).toBe(true);
  expect(sessionStorage.length).toBe(0);
  expect(screen.queryByRole("note")).toBeNull();
  fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "Thanks" } });
  submit();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Cancel"));
  await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  fireEvent.change(selectResolve(), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "Thanks" } });
  submit();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  fireEvent.change(selectResolve(), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "Thanks" } });
  submit();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  const keys = fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
  expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(keys[1]).not.toBe(keys[0]);
  expect(keys[2]).toBe(keys[1]);
  expect(new Set(keys).size).toBe(3);
  expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toEqual({
    account: "acct_opaque", perkKey: "resolve_currency", duration: "30", amount: 50, reason: "Thanks",
  });
});

it("releases an invalid recipient timezone 409 only on a definitive first RESOLVE attempt", async () => {
  const error = {
    code: "INVALID_RECIPIENT_TIMEZONE",
    message: "The recipient needs a valid time zone before you can grant Resolve.",
  };
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ error }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ error }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ error }, { status: 409 }));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "25" } });
  submitGrant();
  const alert = await screen.findByText(error.message);
  expect(document.activeElement).toBe(alert);
  expect(sessionStorage.getItem(slot)).toBeNull();
  expect(screen.queryByRole("note")).toBeNull();
  submitGrant();
  await screen.findByText("Could not confirm the grant.");
  const key = sessionStorage.getItem(slot);
  expect(key).toBeTruthy();
  submitGrant();
  await screen.findByText(error.message);
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(screen.getByRole("button", { name: "Check grant status" })).toBeTruthy();
  const keys = fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
  expect(keys[0]).not.toBe(key);
  expect(keys.slice(1)).toEqual([key, key]);
  expect(refresh).not.toHaveBeenCalled();
});

it("blocks dismissal and duplicate submissions while a grant is pending", () => {
  const fetch = vi.fn(() => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  const form = grantButton().closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  fireEvent.keyDown(form, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByText("Cancel"));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("omits the amount after switching from currency to a recorded-only perk", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(created(receipt("advanced_insights", { expiresAt: null })));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "20" } });
  fireEvent.click(radio("Feature Access"));
  fireEvent.click(radio("Advanced Insights"));
  expect(screen.queryByLabelText("RESOLVE amount")).toBeNull();
  expect(screen.getByText(/recorded entitlements only/)).toBeTruthy();
  fireEvent.click(radio("Permanent"));
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    account: "acct_opaque", perkKey: "advanced_insights", duration: "permanent", reason: "",
  });
});

it.each(PERK_CATALOGUE)("submits only the selected catalogue key: $key", async ({ key, label, kind }) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(created(receipt(key, {
    resolveAmount: kind === "resolve" ? 10 : null, expiresAt: afterDays(7),
  })));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  if (kind === "feature") {
    fireEvent.click(radio("Feature Access"));
    expect(within(screen.getByRole("group", { name: "Available Premium Perks" })).getAllByRole("radio")).toHaveLength(4);
  }
  fireEvent.click(radio(label));
  if (kind === "resolve") fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "10" } });
  fireEvent.click(radio("7 days"));
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    account: "acct_opaque", perkKey: key, duration: "7", reason: "", ...(kind === "resolve" ? { amount: 10 } : {}),
  });
  expect(sessionStorage.length).toBe(0);
});

it("persists only a UUID before POST, retries a lost reply after remount and rotates after success", async () => {
  const keys: string[] = [];
  const stored: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => {
    keys.push(new Headers(init?.headers).get("Idempotency-Key")!);
    stored.push(JSON.stringify(sessionStorage));
    if (keys.length === 1) throw new Error("lost reply");
    return created(receipt("resolve_currency", { resolveAmount: 9876, reason: "private note" }), keys.length === 2);
  });
  vi.stubGlobal("fetch", fetch);
  function enterCurrency() {
    fireEvent.click(screen.getByRole("button", { name: "Grant Perk" }));
    fireEvent.click(radio("Resolve Currency"));
    fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "9876" } });
    fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "private note" } });
  }
  const first = render(<GrantPerkButton accountRef="acct_opaque" />);
  enterCurrency();
  expect(sessionStorage.length).toBe(0);
  submitGrant();
  await screen.findByRole("alert");
  expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(JSON.parse(stored[0]!)).toEqual({ "ethos.owner.pending-grant": keys[0] });
  first.unmount();
  render(<GrantPerkButton accountRef="acct_opaque" />);
  enterCurrency();
  expect(screen.getByRole("note").textContent).toContain("re-enter the same details");
  expect(fetch).toHaveBeenCalledTimes(1);
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(keys[1]).toBe(keys[0]);
  expect(sessionStorage.length).toBe(0);
  enterCurrency();
  expect(screen.queryByRole("note")).toBeNull();
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(keys[2]).not.toBe(keys[1]);
});

const slot = "ethos.owner.pending-grant";
const checkStatus = () => fireEvent.click(screen.getByRole("button", { name: "Check grant status" }));
const acknowledge = () => screen.getByRole("button", { name: "Acknowledge and start a new grant" });

it("retains one UUID for incomplete or mismatched receipts until a matching 201 for 25 RESOLVE", async () => {
  const valid = receipt("resolve_currency", { resolveAmount: 25, reason: "Thanks", expiresAt: afterDays(90) });
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "25" } });
  fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "  Thanks  " } });
  fireEvent.click(radio("90 days"));
  for (const response of [
    Response.json({ grant: {} }, { status: 201 }), Response.json({ grant: valid }),
    Response.json({ grant: valid }, { status: 202 }), new Response("not JSON", { status: 201 }),
    ...[
      { id: " " }, { account: undefined }, { account: "acct_other" }, { perkKey: "premium_access" },
      { perkKind: "feature" }, { resolveAmount: null }, { resolveAmount: 26 }, { reason: " Thanks " },
      { grantedAt: "not ISO" }, { expiresAt: null }, { expiresAt: afterDays(30) }, { label: undefined },
      { description: undefined }, { state: "unknown" }, { state: "revoked" }, { revokedAt: "invalid" },
      { revokeReason: "not revoked" },
    ].map((change) => Response.json({ grant: { ...valid, ...change } }, { status: 201 })),
  ]) {
    fetch.mockResolvedValueOnce(response);
    await act(async () => { submitGrant(); });
    const key = new Headers(fetch.mock.calls[0]![1]?.headers).get("Idempotency-Key");
    expect(key).toBeTruthy();
    expect(sessionStorage.getItem(slot)).toBe(key);
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/Grant not confirmed/);
    expect(screen.getByRole("dialog").textContent).not.toContain(valid.id);
    expect(screen.getByRole("button", { name: "Check grant status" })).toBeTruthy();
  }
  fetch.mockResolvedValueOnce(created(valid));
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(sessionStorage.length).toBe(0);
  expect(new Set(fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).size).toBe(1);
  expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({
    account: "acct_opaque", perkKey: "resolve_currency", duration: "90", reason: "Thanks", amount: 25,
  });
});

it.each(["expired", "revoked"] as const)("accepts a complete %s premium replay without granting again", async (state) => {
  const key = crypto.randomUUID();
  sessionStorage.setItem(slot, key);
  const grant = receipt("premium_access", {
    state, grantedAt: "2020-01-01T12:00:00.000Z", expiresAt: "2020-01-31T12:00:00.000Z",
    revokedAt: state === "revoked" ? "2020-01-03T12:00:00.000Z" : null,
    revokeReason: state === "revoked" ? "Revoked from the owner console" : null,
  });
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(created({ ...grant, resolveAmount: 25 }, true))
    .mockResolvedValueOnce(created(grant, true));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  submitGrant();
  await screen.findByRole("alert");
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(refresh).not.toHaveBeenCalled();
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(sessionStorage.length).toBe(0);
  expect(fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).toEqual([key, key]);
});

it.each(["committed", "consumed"])("requires matching %s verification and acknowledgment after a lost response and conflict", async (status) => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ error: { message: "private internals" } }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "IDEMPOTENCY_KEY_REUSE", message: "Different grant." } }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ status }))
    .mockResolvedValueOnce(created(receipt("resolve_currency", { account: "acct_other", resolveAmount: 500 })));
  vi.stubGlobal("fetch", fetch);
  const first = render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "250" } });
  submitGrant();
  expect((await screen.findByRole("alert")).textContent).not.toContain("private internals");
  const key = sessionStorage.getItem(slot);
  expect(key).toBeTruthy();
  first.unmount();
  render(<GrantPerkButton accountRef="acct_other" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/start a new grant/i)).toBeNull();
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "500" } });
  fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "private reason" } });
  fireEvent.click(radio("90 days"));
  submitGrant();
  await screen.findByText("Different grant.");
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(screen.queryByText(/start a new grant/i)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  checkStatus();
  const confirmation = await screen.findByRole("status");
  expect(confirmation.textContent).toContain("This request was already recorded. No new grant");
  expect(document.activeElement === confirmation).toBe(true);
  expect(screen.getByRole("dialog").textContent).not.toContain(key);
  expect(fetch.mock.calls[2]).toEqual(["/api/owner/perks?reconcile=1", {
    method: "GET", headers: { "Idempotency-Key": key }, mode: "same-origin",
    credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
  }]);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(sessionStorage.getItem(slot)).toBe(key);
  fireEvent.submit(acknowledge().closest("form")!);
  fireEvent.click(acknowledge());
  expect(sessionStorage.length).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(radio("Premium Access").checked).toBe(true);
  expect(radio("30 days").checked).toBe(true);
  expect((screen.getByLabelText(/Reason for Granting/) as HTMLTextAreaElement).value).toBe("");
  await waitFor(() => expect(document.activeElement === radio("Premium Access")).toBe(true));
  fireEvent.click(radio("Resolve Currency"));
  expect((screen.getByLabelText("RESOLVE amount") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "500" } });
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  const headers = fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
  expect(headers.slice(0, 3)).toEqual([key, key, key]);
  expect(headers[3]).not.toBe(key);
});

it("keeps unresolved retries on the same key after missing, malformed, failed and not_found lookups", async () => {
  const key = crypto.randomUUID();
  sessionStorage.setItem(slot, key);
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ status: "not_found" }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ status: "committed", unrelated: "private" }))
    .mockResolvedValueOnce(new Response("invalid JSON"))
    .mockResolvedValueOnce(Response.json({ status: "consumed" }, { status: 503 }))
    .mockRejectedValueOnce(new Error("private"))
    .mockResolvedValueOnce(Response.json({ error: { code: "RESOLVE_NOT_AVAILABLE", message: "Before launch." } }, { status: 409 }))
    .mockResolvedValueOnce(created(receipt("resolve_currency", { resolveAmount: 500 })));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  for (let i = 0; i < 6; i++) {
    checkStatus();
    const failure = await screen.findByRole("alert");
    expect(failure.textContent).toContain("Cannot confirm this request yet");
    expect(failure.textContent).not.toContain("private");
    expect(screen.queryByText(/start a new grant/i)).toBeNull();
    expect(sessionStorage.getItem(slot)).toBe(key);
    expect(fetch.mock.calls[i]?.[1]?.method).toBe("GET");
    expect(refresh).not.toHaveBeenCalled();
  }
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "500" } });
  submitGrant();
  await screen.findByText("Before launch.");
  expect(sessionStorage.getItem(slot)).toBe(key);
  submitGrant();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key")))
    .toEqual(Array(8).fill(key));
  expect(sessionStorage.length).toBe(0);
});

it.each(["rejection", "success", "network failure", "lookup"])("ignores a late %s after a remounted same-key retry loses its reply", async (outcome) => {
  if (outcome === "lookup") sessionStorage.setItem(slot, crypto.randomUUID());
  let complete!: (response: Response) => void;
  let fail!: (error: Error) => void;
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementationOnce(() => new Promise<Response>((resolve, reject) => { complete = resolve; fail = reject; }))
    .mockRejectedValueOnce(new Error("retry reply lost"))
    .mockResolvedValueOnce(Response.json({ status: "committed" }));
  vi.stubGlobal("fetch", fetch);
  const first = render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  if (outcome === "lookup") checkStatus();
  else submitGrant();
  const key = sessionStorage.getItem(slot);
  expect(key).toBeTruthy();
  first.unmount();
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  submitGrant();
  const alert = await screen.findByRole("alert");
  expect(sessionStorage.getItem(slot)).toBe(key);
  await act(async () => {
    if (outcome === "network failure") fail(new Error("late failure"));
    else if (outcome === "lookup") complete(Response.json({ status: "committed" }));
    else if (outcome === "success") complete(created(receipt()));
    else complete(Response.json({ error: { code: "VALIDATION_ERROR", message: "Late rejection." } }, { status: 400 }));
  });
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(screen.getByRole("alert")).toBe(alert);
  expect(refresh).not.toHaveBeenCalled();
  checkStatus();
  await screen.findByRole("status");
  expect(fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).toEqual([key, key, key]);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem(slot)).toBe(key);
});

it("preserves pending work on same-recipient renders but isolates a recipient change during POST", async () => {
  let complete!: (response: Response) => void;
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { complete = resolve; }))
    .mockResolvedValueOnce(Response.json({ status: "committed" }));
  vi.stubGlobal("fetch", fetch);
  const view = render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.change(screen.getByLabelText(/Reason for Granting/), { target: { value: "private reason" } });
  submitGrant();
  const key = sessionStorage.getItem(slot);
  expect(key).toBeTruthy();
  view.rerender(<GrantPerkButton accountRef="acct_opaque" />);
  expect(screen.getByText("Granting…")).toBeTruthy();
  view.rerender(<GrantPerkButton accountRef="acct_other" />);
  await act(async () => { complete(created(receipt("premium_access", { reason: "private reason" }))); });
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(refresh).not.toHaveBeenCalled();
  expect((screen.getByLabelText(/Reason for Granting/) as HTMLTextAreaElement).value).toBe("");
  checkStatus();
  await screen.findByRole("status");
  view.rerender(<GrantPerkButton accountRef="acct_other" />);
  fireEvent.click(acknowledge());
  expect(sessionStorage.length).toBe(0);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("blocks concurrent checks, POST and dismissal, ignoring a stale status response", async () => {
  const key = crypto.randomUUID();
  const replacement = crypto.randomUUID();
  sessionStorage.setItem(slot, key);
  let resolve!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>((done) => { resolve = done; }));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  const form = grantButton().closest("form")!;
  checkStatus();
  fireEvent.click(screen.getByText("Checking status…"));
  fireEvent.submit(form);
  fireEvent.keyDown(form, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByText("Cancel"));
  expect(fetch).toHaveBeenCalledTimes(1);
  sessionStorage.setItem(slot, replacement);
  resolve(Response.json({ status: "committed" }));
  await screen.findByText(/Cannot confirm this request yet/);
  expect(screen.queryByText(/start a new grant/i)).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  submitGrant();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem(slot)).toBe(replacement);
});

it("never resets a replacement key even after a confirmed lookup", async () => {
  const replacement = crypto.randomUUID();
  sessionStorage.setItem(slot, crypto.randomUUID());
  const fetch = vi.fn(async () => Response.json({ status: "consumed" }));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  checkStatus();
  await screen.findByRole("status");
  sessionStorage.setItem(slot, replacement);
  fireEvent.click(acknowledge());
  expect(screen.getByRole("alert").textContent).toContain("Reopen the dialog");
  expect(sessionStorage.getItem(slot)).toBe(replacement);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps a lost credit unresolved on a wrong-recipient reply and rechecks after dismissal", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new Error("lost reply"))
    .mockResolvedValueOnce(created(receipt("premium_access", { account: "acct_other" })))
    .mockResolvedValueOnce(Response.json({ status: "committed" }));
  vi.stubGlobal("fetch", fetch);
  const first = render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "250" } });
  submitGrant();
  await screen.findByRole("alert");
  const key = sessionStorage.getItem(slot);
  expect(key).toBeTruthy();
  first.unmount();
  render(<GrantPerkButton accountRef="acct_opaque" />);
  const trigger = screen.getByText("Grant Perk");
  fireEvent.click(trigger);
  submitGrant();
  await screen.findByRole("alert");
  expect(refresh).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(slot)).toBe(key);
  checkStatus();
  const confirmation = await screen.findByRole("status");
  fireEvent.keyDown(confirmation, { key: "Escape" });
  await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  fireEvent.click(trigger);
  expect(screen.queryByText(/start a new grant/i)).toBeNull();
  expect(screen.getByRole("button", { name: "Check grant status" })).toBeTruthy();
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("fails closed when storage reads or acknowledgment removal throw", async () => {
  const key = crypto.randomUUID();
  sessionStorage.setItem(slot, key);
  const fetch = vi.fn(async () => Response.json({ status: "committed" }));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  checkStatus();
  await screen.findByText(/Cannot confirm this request yet/);
  submitGrant();
  expect(fetch).not.toHaveBeenCalled();
  read.mockRestore();
  checkStatus();
  await screen.findByRole("status");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("blocked"); });
  fireEvent.click(acknowledge());
  expect(screen.getByRole("alert").textContent).toContain("storage is unavailable");
  expect(sessionStorage.getItem(slot)).toBe(key);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/start a new grant/i)).toBeNull();
});

it("blocks currency when session storage is unavailable", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  fireEvent.click(radio("Resolve Currency"));
  fireEvent.change(screen.getByLabelText("RESOLVE amount"), { target: { value: "500" } });
  submitGrant();
  expect((await screen.findByRole("alert")).textContent).toContain("enable session storage");
  expect(fetch).not.toHaveBeenCalled();
});

it("does not clear a different unresolved UUID when an earlier request finishes", async () => {
  const replacement = crypto.randomUUID();
  vi.stubGlobal("fetch", vi.fn(async () => {
    sessionStorage.setItem("ethos.owner.pending-grant", replacement);
    return created(receipt());
  }));
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  submitGrant();
  await screen.findByRole("alert");
  expect(refresh).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("ethos.owner.pending-grant")).toBe(replacement);
});

it("clears a definitive validation rejection, but not an unconfirmed success or busy retry", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid duration." } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ error: { code: "GRANT_BUSY", message: "Retry this request." } }, { status: 409 }));
  vi.stubGlobal("fetch", fetch);
  render(<GrantPerkButton accountRef="acct_opaque" />);
  fireEvent.click(screen.getByText("Grant Perk"));
  submitGrant();
  await screen.findByText("Invalid duration.");
  expect(sessionStorage.length).toBe(0);
  submitGrant();
  await screen.findByText(/Grant not confirmed/);
  const key = sessionStorage.getItem("ethos.owner.pending-grant");
  expect(key).toBeTruthy();
  submitGrant();
  await screen.findByText("Retry this request.");
  expect(sessionStorage.getItem("ethos.owner.pending-grant")).toBe(key);
  expect(refresh).not.toHaveBeenCalled();
});

it("requires confirmation before revocation and explains that the wallet is unchanged", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<PerkRevokeButton perkId="perk" label="Resolve Currency" />);
  fireEvent.click(screen.getByText("Revoke"));
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/wallet/i));
  expect(fetch).not.toHaveBeenCalled();
});

it("revokes only the confirmed grant and refreshes the profile", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ grant: receipt("premium_access", {
    id: "test-grant", state: "revoked", revokedAt: new Date().toISOString(), revokeReason: "Revoked from the owner console",
  }) }));
  vi.stubGlobal("fetch", fetch);
  render(<PerkRevokeButton perkId="test-grant" label="Premium Access" />);
  fireEvent.click(screen.getByRole("button", { name: "Revoke Premium Access" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/api/owner/perks/test-grant", expect.objectContaining({ method: "DELETE" }));
});
