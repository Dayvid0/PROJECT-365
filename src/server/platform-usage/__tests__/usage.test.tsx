import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Exercise real migrations, writes, guard and report queries. Only the incoming
// Next request context and Better Auth's session result are replaced here.
const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/ethos-usage-`);
  process.env.TURSO_DATABASE_URL = `file:${dir}/test.db`;
  return { dir, session: vi.fn() };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const afterTasks = vi.hoisted(() => [] as Array<(() => unknown) | Promise<unknown>>);
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (task: (() => unknown) | Promise<unknown>) => {
      afterTasks.push(task);
    },
  };
});
vi.mock("@/server/auth", () => ({ auth: { api: { getSession: fixture.session } } }));

import { DAY, usageWindow, utcDay } from "@/domain/platform-analytics";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { loadRegisteredUsers } from "@/server/dal/registered-users";
import { db, libsqlClient as client, users } from "@/server/db";
import { GET as download } from "@/app/api/platform/report/route";
import { POST as consent } from "@/app/api/platform/consent/route";
import * as ingestion from "@/app/api/platform/events/route";
import { POST as onboard } from "@/app/api/workspace/onboarding/route";
import { POST as createHabit } from "@/app/api/workspace/habits/route";
import { PUT as saveLogs } from "@/app/api/workspace/logs/route";
import { PUT as saveReview } from "@/app/api/workspace/weekly-review/route";
import OwnerPage from "@/app/usage-dashboard/insights/page";
import { routeErrorResponse } from "@/server/http/responses";
import { POST as reportError } from "@/app/api/platform/errors/route";
import { appendEvent, consentingVisitor } from "../collection";
import { loadOwnerErrors } from "../errors";
import { summarizeUsage } from "../report";

const origin = "https://ethos.example";
const owner = "owner-in-this-database";
const member = "ordinary-account";
const ownerName = "Example Owner", memberName = "Example Member";
const authAs = (id: string | null) =>
  fixture.session.mockResolvedValue(
    id ? { user: { id, email: "moderator@example.test" }, session: { userId: id } } : null
  );
const page = (params = {}) => OwnerPage({ searchParams: Promise.resolve(params) });
const csv = (query = "") => download(new Request(`${origin}/api/platform/report${query}`));
const landing = () =>
  ({ name: "screen_viewed", screen: "landing", viewport: "compact", id: randomUUID() }) as const;
// Each simulated request comes from its own source IP (as the platform
// would present), so per-IP telemetry limits don't couple unrelated tests.
let ipCounter = 0;
const request = (body: unknown, cookie = "", extra = {}) =>
  new Request(`${origin}/api`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie, "x-forwarded-for": `203.0.113.${++ipCounter}`, ...extra },
    body: JSON.stringify(body),
  });
const payload = (body: unknown, cookie: string, extra = {}) =>
  ingestion.POST(request(body, cookie, extra));
async function optIn() {
  const res = await consent(request({ enabled: true }));
  expect(res.status).toBe(204);
  const cookies = res.headers.getSetCookie();
  expect(cookies.find((v) => v.startsWith("dm_usage_browser="))).toMatch(/HttpOnly/i);
  return cookies.map((v) => v.split(";")[0]).join("; ");
}
const eventCount = async () =>
  (await client.execute("SELECT count(*) AS n FROM platform_events")).rows[0]?.n;
async function flushAfterTasks() {
  const tasks = afterTasks.splice(0);
  await Promise.all(tasks.map((task) => Promise.resolve(typeof task === "function" ? task() : task)));
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve("drizzle") });
});
beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM platform_events",
      "DELETE FROM platform_browser_consents",
      "DELETE FROM platform_errors",
      "DELETE FROM users",
    ],
    "write"
  );
  await db.insert(users).values([
    { id: owner, name: ownerName, email: "owner@example.test", createdAt: new Date("2020-03-01T00:00:01Z") },
    { id: member, name: memberName, email: "moderator@example.test", createdAt: new Date("2020-02-29T23:59:59Z") },
  ]);
  vi.stubEnv("DAYMARK_OWNER_ID", owner);
  vi.stubEnv("DAYMARK_USAGE_ENABLED", "true");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-test-only-with-at-least-thirty-two-characters");
  vi.stubEnv("MODERATOR_EMAILS", "moderator@example.test");
  vi.stubEnv("MODERATOR_CONTACT_EMAIL", "contact@example.test");
  fixture.session.mockReset();
  authAs(null);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => {
  client.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("private usage reports", () => {
  it("requires a fresh, exact owner session for both page and CSV, even for invalid filters", async () => {
    await expect(page()).rejects.toHaveProperty("digest", expect.stringContaining("NEXT_REDIRECT"));
    await expect(loadRegisteredUsers()).rejects.toBeInstanceOf(UnauthorizedError);
    expect((await csv()).status).toBe(401);
    authAs(member); // Also an allowlisted moderator, but not the owner.
    await expect(loadRegisteredUsers()).rejects.toBeInstanceOf(ForbiddenError);
    await expect(page({ usersPage: "2" })).rejects.toHaveProperty("digest", expect.stringContaining("404"));
    await expect(page({ range: "invalid" })).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("404")
    );
    expect((await csv("?range=invalid")).status).toBe(403);
    authAs(owner);
    expect(renderToStaticMarkup(await page())).toContain("No observations yet");
    expect((await csv()).status).toBe(409);
    expect((await csv("?range=invalid")).status).toBe(400);
    expect(
      fixture.session.mock.calls.every(([args]) => args.query.disableCookieCache === true)
    ).toBe(true);
    vi.stubEnv("DAYMARK_OWNER_ID", "");
    expect((await csv()).status).toBe(403);
    await expect(loadRegisteredUsers()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("distinguishes disabled collection and a query failure from measured zero", async () => {
    authAs(owner);
    vi.stubEnv("DAYMARK_USAGE_ENABLED", "false");
    const disabled = renderToStaticMarkup(await page());
    expect(disabled).toContain("Tracking is not configured");
    expect(disabled).toContain(memberName);
    expect((await consent(request({ enabled: true }))).status).toBe(403);
    vi.stubEnv("DAYMARK_USAGE_ENABLED", "true");
    await client.execute("ALTER TABLE platform_events RENAME TO simulated_outage");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const unavailable = renderToStaticMarkup(await page());
      expect(unavailable).toContain("Reporting is unavailable");
      expect(unavailable).toContain(memberName);
      expect((await csv()).status).toBe(503);
    } finally {
      warning.mockRestore();
      await client.execute("ALTER TABLE simulated_outage RENAME TO platform_events");
    }
  });

  it("shows measured visits without implying that every section has observations", async () => {
    await payload(landing(), await optIn());
    authAs(owner);
    const html = renderToStaticMarkup(await page({ range: "7" }));
    expect(html).toContain("1 browser · 1 visit");
    expect(html).toContain("View trend as a table");
    expect(html).toContain("No feature actions recorded in this period yet.");
    expect(html).toContain("No visitors are eligible for a retention measurement yet.");
  });
});

describe("owner account directory", () => {
  it("shows sign-ups with no observations, even outside the selected UTC period", async () => {
    authAs(owner);
    const html = renderToStaticMarkup(await page({ range: "7", through: utcDay(Date.now() - DAY) }));
    for (const text of [
      'href="#users"', 'id="users"', "Registered users", "No observations yet", "2 accounts",
      ownerName, memberName, "Mar 1, 2020", "Feb 29, 2020",
    ]) expect(html).toContain(text);
    expect(html.indexOf(ownerName)).toBeLessThan(html.indexOf(memberName));
    for (const privateValue of [member, owner, "moderator@example.test", "owner@example.test"])
      expect(html).not.toContain(privateValue);
    expect(await eventCount()).toBe(0);
  });

  it("pages through tied sign-up dates and keeps older accounts reachable on this dashboard", async () => {
    authAs(owner);
    await db.insert(users).values(Array.from({ length: 25 }, (_, i) => ({
      id: `signup-${String(i).padStart(2, "0")}`, name: `Signup ${i}`, email: `qa-${i}@example.test`,
      createdAt: new Date("2021-01-01T00:00:00Z"),
    })));
    const through = utcDay(Date.now() - DAY);
    const first = renderToStaticMarkup(await page({ range: "7", through }));
    expect(first).toContain("27 accounts");
    expect(first).toContain("Signup 24");
    expect(first).not.toContain(memberName);
    expect(first).toContain(`range=7&amp;through=${through}&amp;usersPage=2#users`);
    const second = renderToStaticMarkup(await page({ range: "7", through, usersPage: "2" }));
    expect(second).toContain("Page 2 of 2");
    expect(second).toContain(ownerName);
    expect(second).toContain(memberName);
    expect(second).not.toContain("Signup 24");
    expect(second).toContain(`range=7&amp;through=${through}&amp;usersPage=1#users`);
    expect(renderToStaticMarkup(await page({ usersPage: "3" }))).toContain("Back to newest sign-ups");
  });

  it("distinguishes an empty directory from an unreadable one while serving the aggregate CSV", async () => {
    authAs(owner);
    await payload(landing(), await optIn());
    await client.execute("DELETE FROM users");
    expect(renderToStaticMarkup(await page())).toContain("No registered accounts yet");
    await client.execute("ALTER TABLE users RENAME COLUMN name TO simulated_outage");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const html = renderToStaticMarkup(await page());
      expect(html).toContain("The account directory is unavailable");
      expect(html).not.toContain("No registered accounts yet");
      expect((await csv()).status).toBe(200);
    } finally {
      warning.mockRestore();
      await client.execute("ALTER TABLE users RENAME COLUMN simulated_outage TO name");
    }
  });
});

describe("browser consent and ingestion", () => {
  it("accepts the configured browser origin behind a proxy and sets cookies for public HTTPS", async () => {
    const proxied = (headers: Record<string, string>) =>
      new Request("http://localhost:3197/api/platform/consent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          "sec-fetch-site": "same-origin",
          ...headers,
        },
        body: JSON.stringify({ enabled: true }),
      });
    const res = await consent(proxied({}));
    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie().every((cookie) => cookie.includes("Secure"))).toBe(true);
    expect(
      (
        await consent(
          proxied({ origin: "https://other.example", "x-forwarded-host": "other.example" })
        )
      ).status
    ).toBe(403);
    expect((await consent(proxied({ "sec-fetch-site": "same-site" }))).status).toBe(403);
  });

  it("accepts only bounded, allowlisted same-origin input; private screens need a session", async () => {
    const event = landing();
    await payload(event, "");
    expect(await eventCount()).toBe(0);
    const cookie = await optIn();
    expect((await payload(event, cookie, { origin: "https://elsewhere.example" })).status).toBe(
      403
    );
    expect((await payload(event, cookie, { "content-type": "text/plain" })).status).toBe(415);
    expect((await payload({ ...event, note: "private" }, cookie)).status).toBe(400);
    expect((await payload({ ...event, screen: "/app/grid?private" }, cookie)).status).toBe(400);
    expect((await payload({ id: event.id, name: "habit_created" }, cookie)).status).toBe(400);
    expect((await payload({ ...event, note: "x".repeat(600) }, cookie)).status).toBe(413);
    expect((await payload({ ...event, screen: "grid" }, cookie)).status).toBe(401);
    expect((await payload({ id: event.id, name: "weekly_review_opened" }, cookie)).status).toBe(
      401
    );
    await payload(event, cookie.replace(/dm_usage_browser=[^;]*/, "dm_usage_browser=invalid"));
    expect(await eventCount()).toBe(0);
    expect((await payload(event, cookie)).status).toBe(204);
    await payload(event, cookie); // Network retry.
    authAs(member);
    await payload({ id: randomUUID(), name: "weekly_review_opened" }, cookie);
    const counts = (
      await client.execute(
        "SELECT count(*) AS n, count(DISTINCT visitor) AS people, count(DISTINCT visit) AS visits FROM platform_events"
      )
    ).rows[0];
    expect(counts).toMatchObject({ n: 2, people: 1, visits: 1 });
    expect(ingestion).not.toHaveProperty("GET");
  });

  it("honors DNT/GPC and erases only the withdrawing browser, including late-arriving writes", async () => {
    const a = await optIn(),
      b = await optIn();
    for (const signal of [{ dnt: "1" }, { "sec-gpc": "1" }, { "x-daymark-usage": "off" }]) {
      expect((await consent(request({ enabled: true }, "", signal))).status).toBe(403);
      await payload(landing(), a, signal);
    }
    expect(await eventCount()).toBe(0);
    await payload(landing(), a);
    await payload(landing(), b);
    const erasure = await consent(request({ enabled: false }, a, { dnt: "1" }));
    expect(erasure.status).toBe(204);
    expect(erasure.headers.getSetCookie().every((c) => c.includes("Max-Age=0"))).toBe(true);
    await payload(landing(), a); // Already in flight with the old signed cookie.
    expect(await eventCount()).toBe(1);
    expect(
      (await client.execute("SELECT count(*) AS n FROM platform_browser_consents")).rows[0]?.n
    ).toBe(1);
  });
});

describe("observed usage calculations", () => {
  it("sessionizes across midnight and tabs, rolls over at exactly 30 minutes, and keeps rolling MAU independent", async () => {
    const cookie = await optIn();
    const a = consentingVisitor(new Headers({ cookie }))!;
    const b = consentingVisitor(new Headers({ cookie: await optIn() }))!;
    const at = Date.parse("2026-09-17T23:59:00Z");
    const earlier = at - 15 * DAY;
    await appendEvent(b, { name: "weekly_review_completed" }, "prior", earlier);
    await appendEvent(a, landing(), "landing", at);
    await appendEvent(a, { name: "onboarding_completed" }, "setup", at + 60_000);
    await appendEvent(a, { name: "check_in_completed", units: 2 }, "done", at + 120_000);
    await appendEvent(a, { ...landing(), viewport: "wide" }, "next", at + 32 * 60_000);
    expect(await appendEvent(a, landing(), "next", at + 32 * 60_000)).toBe(false);
    const w = usageWindow("7", "2026-09-18", at + 2 * DAY)!;
    const result = await summarizeUsage(client, w);
    expect(result).toMatchObject({
      visitors: 1,
      visits: 2,
      returning: 1,
      dau: 1,
      wau: 1,
      mau: 2,
      duration: 120_000,
      timedVisits: 1,
      frequency: [0, 1, 0, 0],
      funnel: [1, 1, 1],
    });
    expect(result.trend.slice(-2)).toEqual([
      { from: "2026-09-17", through: "2026-09-17", visits: 1, visitors: 1 },
      { from: "2026-09-18", through: "2026-09-18", visits: 2, visitors: 1 },
    ]);
    expect(result.devices.map((d) => d.count)).toEqual([1, 0, 1]);
    expect(result.actions.find((v) => v.name === "check_in_completed")).toMatchObject({
      count: 2,
      reach: 1,
    });
    expect(
      (await summarizeUsage(client, usageWindow("7", "2026-10-01", at + 20 * DAY)!)).visits
    ).toBe(0);
  });

  it("uses exact, fully elapsed retention days and leaves pre-observation buckets unavailable", async () => {
    const start = Date.parse("2026-09-01T00:00:00Z"),
      m = 60_000;
    for (const [label, instants] of [
      ["a", [DAY - m, DAY + m, 7 * DAY + m, 30 * DAY + m]],
      ["b", [m, 2 * DAY + m]],
      ["c", [30 * DAY + m]],
    ] as const) {
      const browser = consentingVisitor(new Headers({ cookie: await optIn() }))!;
      for (const delta of instants)
        await appendEvent(browser, landing(), `${label}-${delta}`, start + delta);
    }
    const halfDay = start + 30 * DAY + 12 * 60 * m;
    const interim = await summarizeUsage(client, usageWindow("90", undefined, halfDay)!);
    expect(interim.trend[0]?.visits).toBeNull();
    expect(interim.retention).toEqual([
      { day: 1, eligible: 2, returned: 1 },
      { day: 7, eligible: 2, returned: 1 },
      { day: 30, eligible: 0, returned: 0 },
    ]);
    const mature = await summarizeUsage(client, usageWindow("90", "2026-10-01", halfDay + DAY)!);
    expect(mature.retention.at(-1)).toEqual({ day: 30, eligible: 2, returned: 1 });
    expect(usageWindow("7", "2026-09-31", halfDay)).toBeNull();
    expect(usageWindow("90", "2026-01-01", halfDay)).toBeNull();
  });

  it("ignores out-of-order funnel steps even with equal timestamps, and prunes expired history", async () => {
    const visitor = consentingVisitor(new Headers({ cookie: await optIn() }))!;
    const now = Date.now();
    await appendEvent(visitor, landing(), "outdated", now - 125 * DAY);
    await appendEvent(visitor, { name: "onboarding_completed" }, "onboarded", now);
    await appendEvent(visitor, landing(), "landed", now);
    await appendEvent(visitor, { name: "check_in_completed" }, "done", now);
    const r = await summarizeUsage(client, usageWindow("90", undefined, now)!);
    expect(r.funnel).toEqual([1, 0, 0]);
    expect(r.oldest).toBe(now);
    expect(r.duration).toBeNull();
    expect(await eventCount()).toBe(3);
  });
});

it("measures successful workspace mutations without importing personal content into reports", async () => {
  const cookie = await optIn();
  const habitBody = { name: "Private habit title", category: "health", color: "#abcdef", order: 0 };
  expect((await createHabit(request(habitBody, cookie))).status).toBe(401);
  authAs(member);
  expect((await onboard(request({ mode: "defaults" }, cookie))).status).toBe(200);
  await onboard(request({ mode: "scratch" }, cookie));
  expect((await createHabit(request({ name: "" }, cookie))).status).toBe(400);
  const habit = await createHabit(request(habitBody, cookie));
  expect(habit.status).toBe(201);
  const {
    habit: { id: habitId },
  } = await habit.json();
  const updatedAt = new Date().toISOString(),
    date = utcDay(Date.now());
  const entry = { habitId, updatedAt, date, status: 1, note: "Private check-in note" };
  const checks = [
    entry,
    { ...entry, occurrence: 2, source: "timer" },
    { ...entry, occurrence: 3, status: 0.5 },
    { ...entry, occurrence: 4, source: "import" },
  ];
  expect((await saveLogs(request(checks, cookie))).status).toBe(200);
  await saveLogs(request(checks, cookie));
  await saveReview(request({ week: date, note: "Private reflection" }, cookie));
  await saveReview(request({ week: date, note: "  " }, cookie));
  await createHabit(request(habitBody, cookie, { dnt: "1" }));
  // Every route deferred recordAction via after(); nothing is written before the response closes.
  expect(await eventCount()).toBe(0);
  await flushAfterTasks();
  expect(await eventCount()).toBe(4);
  authAs(owner);
  const report = await csv();
  expect(report.status).toBe(200);
  expect(report.headers.get("cache-control")).toContain("no-store");
  const text = await report.text();
  expect(text).toContain('"Check-in completed","2","1"');
  for (const label of ["Onboarding completed", "Habit created", "Weekly review saved"])
    expect(text).toContain(`"${label}","1","1"`);
  const collected = JSON.stringify((await client.execute("SELECT * FROM platform_events")).rows);
  for (const privateValue of [
    habitId,
    member,
    memberName,
    ownerName,
    "moderator@example.test",
    habitBody.name,
    entry.note,
    "Private reflection",
  ]) {
    expect(text + collected).not.toContain(privateValue);
  }
});

it("records server and consented client errors for the owner only", async () => {
  // Client beacon without consent is silently dropped.
  const anon = await reportError(
    request({ id: randomUUID(), name: "TypeError", message: "anon boom" }),
  );
  expect(anon.status).toBe(204);
  expect((await client.execute("SELECT count(*) AS n FROM platform_errors")).rows[0]?.n).toBe(0);

  // Server 500s are recorded from the shared error boundary.
  const warning = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(routeErrorResponse(new Error("kaboom")).status).toBe(500);
  } finally {
    warning.mockRestore();
  }
  await vi.waitFor(async () => {
    const rows = (await client.execute("SELECT source, name, message FROM platform_errors")).rows;
    expect(rows).toEqual([expect.objectContaining({ source: "server", name: "Error", message: "kaboom" })]);
  });

  // Consented client beacon is recorded once (idempotent by id).
  const cookie = await optIn();
  const body = { id: randomUUID(), name: "TypeError", message: "client boom", screen: "today" };
  expect((await reportError(request(body, cookie))).status).toBe(204);
  expect((await reportError(request(body, cookie))).status).toBe(204);

  const window = usageWindow();
  if (!window) throw new Error("Expected a usage window");
  authAs(member);
  await expect(loadOwnerErrors(window)).rejects.toBeInstanceOf(ForbiddenError);
  authAs(owner);
  const stats = await loadOwnerErrors(window);
  expect(stats.state).toBe("ready");
  if (stats.state === "ready") {
    expect(stats.totalInRange).toBe(2);
    expect(stats.serverInRange).toBe(1);
    expect(stats.clientInRange).toBe(1);
    expect(stats.top).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Error", message: "kaboom", source: "server", count: 1 }),
        expect.objectContaining({ name: "TypeError", message: "client boom", source: "client", count: 1 }),
      ]),
    );
  }
  expect(renderToStaticMarkup(await page())).toContain("What broke?");
});
