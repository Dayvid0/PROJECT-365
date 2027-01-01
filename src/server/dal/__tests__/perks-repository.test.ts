import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-perks-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  process.env.DAYMARK_OWNER_ID = "owner-id";
  return { dir, currentUserId: "owner-id" as string | null };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (task: (() => unknown) | Promise<unknown>) => {
      void Promise.resolve(typeof task === "function" ? task() : task).catch(() => undefined);
    },
  };
});
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () =>
        fixture.currentUserId
          ? {
              user: { id: fixture.currentUserId, email: `${fixture.currentUserId}@example.test` },
              session: { userId: fixture.currentUserId },
            }
          : null,
    },
  },
}));

import { DELETE as deleteOwnerPerk } from "@/app/api/owner/perks/[id]/route";
import { GET as getOwnerPerks, POST as postOwnerPerk } from "@/app/api/owner/perks/route";
import { GET as getWorkspacePerks } from "@/app/api/workspace/perks/route";
import { NotFoundError, ValidationError } from "@/server/dal/errors";
import { listOwnerAudit } from "@/server/dal/owner-audit";
import {
  countPerkGrants,
  getPerkGrant,
  grantPerk,
  listActivePerksForUser,
  listPerkGrants,
  listPerksForUser,
  revokePerk,
} from "@/server/dal/perks-repository";
import { getWallet, verifyWalletProjection } from "@/server/dal/resolve-repository";
import {
  db,
  libsqlClient,
  ownerAuditLog,
  resolveRuleVersions,
  resolveTransactions,
  resolveWallets,
  userPerks,
  users,
} from "@/server/db";
import { encodeAccountRef } from "@/server/platform-usage/account-ref";

const origin = "http://localhost";
const OWNER = "owner-id";
const MEMBER = "member-id";
const OTHER = "other-id";
const DAY_MS = 86_400_000;

const asUser = (id: string | null) => {
  fixture.currentUserId = id;
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db
    .insert(users)
    .values([
      { id: OWNER, name: "Owner Person", email: "owner-id@example.test", timezone: "UTC" },
      { id: MEMBER, name: "Member Person", email: "member-id@example.test", timezone: "UTC" },
      { id: OTHER, name: "Other Person", email: "other-id@example.test", timezone: "UTC" },
    ])
    .onConflictDoNothing();
});

beforeEach(async () => {
  asUser(OWNER);
  vi.stubEnv("RESOLVE_LAUNCH_DATE", undefined);
  vi.stubEnv("RESOLVE_LAUNCH_AT", undefined);
  await db.update(users).set({ timezone: "UTC" }).where(eq(users.id, MEMBER));
  await db.delete(resolveRuleVersions);
  await db.delete(ownerAuditLog);
  await db.delete(resolveTransactions);
  await db.delete(resolveWallets);
  await db.delete(userPerks);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function expectNoGrant() {
  expect(await db.select().from(userPerks)).toEqual([]);
  expect(await db.select().from(resolveTransactions)).toEqual([]);
  expect(await db.select().from(resolveWallets)).toEqual([]);
  expect(await db.select().from(ownerAuditLog)).toEqual([]);
}

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("perks repository", () => {
  it("also gates trusted unkeyed currency grants without a launch date", async () => {
    await expect(grantPerk({
      userId: MEMBER,
      perkKey: "resolve_currency",
      durationDays: null,
      amount: 250,
      actorId: OWNER,
    })).rejects.toMatchObject({ code: "RESOLVE_NOT_AVAILABLE" });
    await expectNoGrant();
  });

  it("grants resolve_currency as a real ledger adjustment and rebuilds the wallet", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const grant = await grantPerk({
      userId: MEMBER,
      perkKey: "resolve_currency",
      durationDays: null,
      reason: "Thanks",
      amount: 250,
      actorId: OWNER,
    });

    expect(grant.state).toBe("active");
    expect(grant.resolveAmount).toBe(250);
    expect(grant.resolveTxId).toBeTruthy();

    const [row] = await db.select().from(userPerks).where(eq(userPerks.id, grant.id));
    expect(row?.resolveAmount).toBe(250);
    expect(row?.resolveTxId).toBe(grant.resolveTxId);

    const txs = await db
      .select()
      .from(resolveTransactions)
      .where(eq(resolveTransactions.userId, MEMBER));
    expect(txs).toHaveLength(1);
    expect(txs[0]?.kind).toBe("adjustment");
    expect(txs[0]?.amountResolve).toBe(250);
    expect(txs[0]?.reason).toBe("perk_grant");
    expect(txs[0]?.idempotencyKey).toBe(`perk-grant:${grant.id}`);

    const wallet = await getWallet(MEMBER);
    expect(wallet?.availableBalance).toBe(250);
    expect(wallet?.lifetimeEarned).toBe(250);
    expect((await verifyWalletProjection(MEMBER)).consistent).toBe(true);
  });

  it("computes expiry for timed grants and excludes them once expired", async () => {
    const grant = await grantPerk({
      userId: MEMBER,
      perkKey: "premium_access",
      durationDays: 7,
      actorId: OWNER,
    });

    expect(grant.expiresAt).toBe(
      new Date(Date.parse(grant.grantedAt) + 7 * DAY_MS).toISOString()
    );

    const later = new Date(Date.parse(grant.grantedAt) + 8 * DAY_MS);
    const all = await listPerksForUser(MEMBER, later);
    expect(all.find((perk) => perk.id === grant.id)?.state).toBe("expired");

    const active = await listActivePerksForUser(MEMBER, later);
    expect(active.find((perk) => perk.id === grant.id)).toBeUndefined();
  });

  it("grants non-resolve perks without touching the ledger or wallet", async () => {
    const grant = await grantPerk({
      userId: MEMBER,
      perkKey: "premium_access",
      durationDays: null,
      amount: 500,
      actorId: OWNER,
    });

    expect(grant.resolveAmount).toBeNull();
    expect(grant.resolveTxId).toBeNull();

    const txs = await db
      .select()
      .from(resolveTransactions)
      .where(eq(resolveTransactions.userId, MEMBER));
    expect(txs).toHaveLength(0);
    const wallet = await getWallet(MEMBER);
    expect(wallet?.availableBalance ?? 0).toBe(0);

    const audit = await listOwnerAudit();
    expect(audit[0]?.action).toBe("perk_granted");
  });

  it("revokes a grant as history and leaves the ledger and wallet untouched", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const grant = await grantPerk({
      userId: MEMBER,
      perkKey: "resolve_currency",
      durationDays: null,
      amount: 250,
      actorId: OWNER,
    });

    const revoked = await revokePerk({
      perkId: grant.id,
      actorId: OWNER,
      reason: "Mistake",
    });
    expect(revoked.state).toBe("revoked");
    expect(revoked.revokedAt).toBeTruthy();
    expect(revoked.revokedBy).toBe(OWNER);
    expect(revoked.revokeReason).toBe("Mistake");

    const [row] = await db.select().from(userPerks).where(eq(userPerks.id, grant.id));
    expect(row).toBeDefined();

    const wallet = await getWallet(MEMBER);
    expect(wallet?.availableBalance).toBe(250);

    const audit = await listOwnerAudit();
    expect(audit[0]?.action).toBe("perk_revoked");

    const active = await listActivePerksForUser(MEMBER);
    expect(active.find((perk) => perk.id === grant.id)).toBeUndefined();

    await expect(revokePerk({ perkId: grant.id, actorId: OWNER })).rejects.toBeInstanceOf(
      ValidationError
    );
  });

  it("validates perk grants and revocations", async () => {
    await expect(
      grantPerk({ userId: MEMBER, perkKey: "nope", durationDays: null, actorId: OWNER })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      grantPerk({ userId: MEMBER, perkKey: "premium_access", durationDays: 14, actorId: OWNER })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      grantPerk({
        userId: MEMBER,
        perkKey: "resolve_currency",
        durationDays: null,
        amount: 0,
        actorId: OWNER,
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      grantPerk({
        userId: MEMBER,
        perkKey: "resolve_currency",
        durationDays: null,
        amount: 10001,
        actorId: OWNER,
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      grantPerk({
        userId: "missing-user",
        perkKey: "premium_access",
        durationDays: null,
        actorId: OWNER,
      })
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(revokePerk({ perkId: "missing-perk", actorId: OWNER })).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  it("lists owner audit entries newest first with resolved names and a limit", async () => {
    await db.insert(ownerAuditLog).values([
      {
        id: "audit-old",
        actorId: OWNER,
        action: "account_viewed",
        targetUserId: MEMBER,
        metadata: { view: "profile" },
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
      {
        id: "audit-new",
        actorId: OWNER,
        action: "perk_granted",
        targetUserId: OTHER,
        metadata: null,
        createdAt: new Date("2026-01-02T00:00:00Z"),
      },
    ]);

    const all = await listOwnerAudit();
    expect(all.map((entry) => entry.id)).toEqual(["audit-new", "audit-old"]);
    expect(all[0]).toMatchObject({
      actorName: "Owner Person",
      actorEmail: "owner-id@example.test",
      targetName: "Other Person",
      targetEmail: "other-id@example.test",
      metadata: null,
    });
    expect(all[1]?.metadata).toEqual({ view: "profile" });

    const limited = await listOwnerAudit({ limit: 1 });
    expect(limited).toHaveLength(1);
    expect(limited[0]?.id).toBe("audit-new");
  });

  it("resolves account names in the owner grant list", async () => {
    const grant = await grantPerk({
      userId: MEMBER,
      perkKey: "premium_access",
      durationDays: null,
      actorId: OWNER,
    });

    const grants = await listPerkGrants({ userId: MEMBER });
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      id: grant.id,
      userName: "Member Person",
      userEmail: "member-id@example.test",
    });
    expect((await getPerkGrant(grant.id))?.id).toBe(grant.id);
  });

  it("filters and counts the entire history before paging, including expiry at the boundary", async () => {
    const at = new Date("2027-01-01T00:00:00Z");
    const base = { userId: MEMBER, grantedBy: OWNER, perkKey: "ai_features", perkKind: "feature" } as const;
    await db.insert(userPerks).values([
      { ...base, id: "old-expired", grantedAt: new Date(0), expiresAt: at },
      { ...base, id: "old-revoked", grantedAt: new Date(1), revokedAt: at, expiresAt: at },
      ...Array.from({ length: 101 }, (_, i) => ({
        ...base, id: `active-${i}`, userId: OTHER, grantedAt: new Date(i + 2),
      })),
    ]);
    expect(await listPerkGrants({ at })).toHaveLength(100);
    expect(await listPerkGrants({ at, state: "expired" })).toMatchObject([{ id: "old-expired" }]);
    expect(await listPerkGrants({ at, state: "revoked" })).toMatchObject([{ id: "old-revoked" }]);
    expect(await listPerkGrants({ at, state: "active", offset: 100 })).toMatchObject([{ id: "active-0" }]);
    expect(await countPerkGrants({ at })).toEqual({ total: 103, active: 101, expired: 1, revoked: 1 });
    expect(await countPerkGrants({ at, userId: MEMBER })).toEqual({ total: 2, active: 0, expired: 1, revoked: 1 });
  });
});

describe("perks routes", () => {
  const publicGrantFields = [
    "account", "description", "expiresAt", "grantedAt", "id", "label", "perkKey",
    "perkKind", "reason", "resolveAmount", "revokeReason", "revokedAt", "state",
  ];
  const currency = {
    account: encodeAccountRef(MEMBER),
    perkKey: "resolve_currency",
    duration: "30",
    reason: "Route grant",
    amount: 250,
  };
  // Historical grant ID for OWNER and this key, independent of any live grant row.
  const priorKey = "prior-intent";
  const priorId = "d06d68643b030b30f196b0f536803f050329e5d9773cb56b8a16f9a33f7457f6";
  const postGrant = (body: unknown, key?: string) =>
    postOwnerPerk(
      new Request(`${origin}/api/owner/perks`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(key !== undefined ? { "Idempotency-Key": key } : {}),
        },
        body: JSON.stringify(body),
      })
    );

  const reconcile = (key?: string) =>
    getOwnerPerks(new Request(`${origin}/api/owner/perks?reconcile=1`, {
      headers: key === undefined ? {} : { "Idempotency-Key": key },
    }));

  async function expectReconciliation(key: string, status: "committed" | "consumed" | "not_found") {
    const response = await reconcile(key);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status });
  }

  it("authorizes reconciliation before key validation and never falls back to listing grants", async () => {
    for (const [actor, status] of [[null, 401], [MEMBER, 403]] as const) {
      asUser(actor);
      for (const key of [undefined, priorKey]) {
        const response = await reconcile(key);
        expect(response.status).toBe(status);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(Object.keys(await response.json())).toEqual(["error"]);
      }
    }
    asUser(OWNER);
    for (const key of [undefined, " ", "invalid,key", "x".repeat(201)]) {
      const response = await reconcile(key);
      expect(response.status).toBe(400);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await response.json()).toEqual({
        error: { code: "VALIDATION_ERROR", message: "Invalid grant request. Reload the page and try again." },
      });
    }
    await expectNoGrant();
  });

  it("reconciles a committed grant without exposing details or changing any records", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    expect((await postGrant(currency, priorKey)).status).toBe(201);
    const snapshot = () => Promise.all([
      db.select().from(userPerks),
      db.select().from(ownerAuditLog),
      db.select().from(resolveTransactions),
      db.select().from(resolveWallets),
      db.select().from(resolveRuleVersions),
    ]);
    const before = await snapshot();
    await expectReconciliation(` ${priorKey} `, "committed");
    await expectReconciliation("new-intent", "not_found");
    expect(await snapshot()).toEqual(before);
  });

  it.each(["expired", "revoked"])("reports a historical %s grant as committed", async (state) => {
    await db.insert(userPerks).values({
      id: priorId,
      userId: MEMBER,
      grantedBy: OWNER,
      perkKey: "ai_features",
      perkKind: "feature",
      grantedAt: new Date(0),
      expiresAt: state === "expired" ? new Date(1) : null,
      revokedAt: state === "revoked" ? new Date(1) : null,
    });
    await expectReconciliation(priorKey, "committed");
    expect(await db.select().from(ownerAuditLog)).toEqual([]);
  });

  it("does not reconcile a different actor's grant or audit marker", async () => {
    await grantPerk({
      userId: MEMBER, actorId: OTHER, perkKey: "ai_features", durationDays: null,
      idempotencyKey: priorKey,
    });
    await db.insert(ownerAuditLog).values({
      actorId: OTHER, action: "perk_granted", metadata: { perkId: priorId },
    });
    await expectReconciliation(priorKey, "not_found");
    expect(await db.select().from(ownerAuditLog)).toHaveLength(2);
    expect(await db.select().from(resolveRuleVersions)).toEqual([]);
  });

  it.each([undefined, "2026-02-29", "2099-01-01"])(
    "blocks currency without an eligible launch date (%s) and rolls back all writes",
    async (launch) => {
      vi.stubEnv("RESOLVE_LAUNCH_DATE", launch);
      const response = await postGrant(currency, crypto.randomUUID());
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { message: expect.stringMatching(/Resolve/i) } });
      await expectNoGrant();
      expect(await db.select().from(resolveRuleVersions)).toEqual([]);
    }
  );

  it("uses the recipient's local midnight, not the owner or server date", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2027-01-01");
    await db.update(users).set({ timezone: "America/Los_Angeles" }).where(eq(users.id, MEMBER));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-01T07:59:59.999Z"));
    const key = crypto.randomUUID();
    expect((await postGrant(currency, key)).status).toBe(409);
    await expectNoGrant();
    vi.setSystemTime(new Date("2027-01-01T08:00:00Z"));
    expect((await postGrant(currency, key)).status).toBe(201);
    expect(await db.select().from(resolveTransactions)).toMatchObject([{ timezone: "America/Los_Angeles" }]);
    expect(await db.select().from(resolveRuleVersions)).toMatchObject([
      { version: 1, effectiveFromDate: "2027-01-01" },
    ]);
  });

  it.each(["", "Not/AZone"])("does not fall back to UTC for timezone '%s'", async (timezone) => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    await db.update(users).set({ timezone }).where(eq(users.id, MEMBER));
    const response = await postGrant(currency, crypto.randomUUID());
    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toMatch(/time zone/i);
    await expectNoGrant();
  });

  it.each([
    { effectiveFromDate: "2099-01-01" },
    { effectiveFromDate: "2020-02-31" },
    { effectiveFromDate: "2020-01-01", isActive: false },
    { effectiveFromDate: "2020-01-01", effectiveUntilDate: "2020-01-02" },
    { effectiveFromDate: "2020-01-01", effectiveUntilDate: "invalid" },
  ])("does not override an ineligible stored rule %j with the environment", async (rule) => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    await db.insert(resolveRuleVersions).values({ version: 2, ...rule });
    expect((await postGrant(currency, crypto.randomUUID())).status).toBe(409);
    await expectNoGrant();
    expect(await db.select().from(resolveRuleVersions)).toMatchObject([{ version: 2, ...rule }]);
  });

  it("honors an eligible stored rule even without environment configuration", async () => {
    await db.insert(resolveRuleVersions).values({ version: 2, effectiveFromDate: "2020-01-01" });
    expect((await postGrant(currency, crypto.randomUUID())).status).toBe(201);
    expect((await getWallet(MEMBER))?.availableBalance).toBe(250);
  });

  it("requires a valid header for currency but keeps legacy entitlement grants working", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    for (const key of [undefined, " ", "a,b", "x".repeat(201)]) {
      const response = await postGrant({ ...currency, idempotencyKey: crypto.randomUUID() }, key);
      expect(response.status).toBe(400);
      expect((await response.json()).error.message).toMatch(/reload/i);
    }
    await expectNoGrant();
    expect((await postGrant({ ...currency, perkKey: "premium_access" })).status).toBe(201);
  });

  it("returns one committed grant on concurrent retries and never reissues after revocation", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const key = crypto.randomUUID();
    const replies = await Promise.all([postGrant(currency, key), postGrant(currency, key)]);
    expect(replies.map((response) => response.status)).toEqual([201, 201]);
    expect(replies.filter((response) => response.headers.get("Idempotent-Replay") === "true")).toHaveLength(1);
    const [first, second] = await Promise.all(replies.map((reply) => reply.json()));
    expect(first.grant).toEqual(second.grant);
    expect(first.grant.id).not.toContain(key);
    expect(first.grant.id).not.toContain(OWNER);
    const retry = await postGrant(currency, key);
    expect(await retry.json()).toEqual(first);
    expect(await listPerksForUser(MEMBER)).toHaveLength(1);
    expect(await listOwnerAudit()).toMatchObject([
      { actorId: OWNER, action: "perk_granted", metadata: { perkId: first.grant.id } },
    ]);
    expect(await db.select().from(resolveTransactions)).toMatchObject([
      { amountResolve: 250, idempotencyKey: `perk-grant:${first.grant.id}` },
    ]);
    expect(await getWallet(MEMBER)).toMatchObject({ availableBalance: 250, version: 2 });
    await revokePerk({ perkId: first.grant.id, actorId: OWNER });
    const replay = await postGrant(currency, key);
    expect((await replay.json()).grant).toMatchObject({ id: first.grant.id, state: "revoked" });
    expect(await listOwnerAudit()).toHaveLength(2);
    expect(await getWallet(MEMBER)).toMatchObject({ availableBalance: 250, version: 2 });
  });

  it("keeps an audited key consumed when the original grant and recipient are absent", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    await db.insert(ownerAuditLog).values({
      actorId: OWNER,
      action: "perk_granted",
      targetUserId: "absent-recipient",
      metadata: { perkId: priorId, perkKey: "resolve_currency", resolveAmount: 250 },
    });
    const before = await db.select().from(ownerAuditLog);
    await expectReconciliation(priorKey, "consumed");
    const response = await postGrant(currency, priorKey);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "IDEMPOTENCY_KEY_REUSE",
        message: "This request was already used for a different grant. Start a new grant instead.",
      },
    });
    expect(await db.select().from(userPerks)).toEqual([]);
    expect(await db.select().from(resolveTransactions)).toEqual([]);
    expect(await db.select().from(resolveWallets)).toEqual([]);
    expect(await db.select().from(resolveRuleVersions)).toEqual([]);
    expect(await db.select().from(ownerAuditLog)).toEqual(before);
    expect((await postGrant(currency, crypto.randomUUID())).status).toBe(201);
    expect((await getWallet(MEMBER))?.availableBalance).toBe(250);
  });

  it("ignores unrelated and malformed audit metadata when checking a new key", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const marker = { actorId: OWNER, action: "perk_granted", metadata: { perkId: priorId } } as const;
    await db.insert(ownerAuditLog).values([
      { ...marker, actorId: OTHER },
      { ...marker, action: "perk_revoked" },
      { ...marker, metadata: { perkId: `${priorId}0`, reason: priorId } },
      { ...marker, metadata: null },
    ]);
    // Bypass the JSON encoder only to model an invalid historical value.
    await libsqlClient.execute({
      sql: "INSERT INTO owner_audit_log (id, actor_id, action, metadata, created_at) VALUES (?, ?, ?, ?, ?)",
      args: ["bad-json", OWNER, "perk_granted", '{"perkId":', 0],
    });
    await expectReconciliation(priorKey, "not_found");
    const response = await postGrant(currency, priorKey);
    expect(response.status).toBe(201);
    expect((await response.json()).grant.id).toBe(priorId);
    expect((await getWallet(MEMBER))?.availableBalance).toBe(250);
  });

  it("conflicts on changed intent including target and perk, but allows a fresh key", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const key = crypto.randomUUID();
    expect((await postGrant(currency, key)).status).toBe(201);
    for (const change of [
      { account: encodeAccountRef(OTHER) },
      { perkKey: "premium_access" },
      { duration: "permanent" },
      { amount: 251 },
      { reason: "Other reason" },
    ]) {
      const response = await postGrant({ ...currency, ...change }, key);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "IDEMPOTENCY_KEY_REUSE" } });
    }
    expect(await listPerkGrants()).toHaveLength(1);
    expect(await listOwnerAudit()).toHaveLength(1);
    expect(await db.select().from(resolveTransactions)).toHaveLength(1);
    expect(await db.select().from(resolveWallets)).toMatchObject([{ userId: MEMBER, availableBalance: 250, version: 2 }]);
    expect((await postGrant(currency, crypto.randomUUID())).status).toBe(201);
    expect((await getWallet(MEMBER))?.availableBalance).toBe(500);
  });

  it("allows only one recipient to win a concurrent key conflict", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    const key = crypto.randomUUID();
    const replies = await Promise.all([
      postGrant(currency, key),
      postGrant({ ...currency, account: encodeAccountRef(OTHER) }, key),
    ]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    const conflict = replies.find((reply) => reply.status === 409);
    expect(await conflict?.json()).toMatchObject({ error: { code: "IDEMPOTENCY_KEY_REUSE" } });
    expect(await listPerkGrants()).toHaveLength(1);
    expect(await listOwnerAudit()).toHaveLength(1);
    expect(await db.select().from(resolveTransactions)).toHaveLength(1);
    expect(await db.select().from(resolveWallets)).toMatchObject([{ availableBalance: 250, version: 2 }]);
  });

  it("scopes intent keys to the actor and also deduplicates keyed entitlements", async () => {
    const input = {
      userId: MEMBER, actorId: OWNER, durationDays: 7, perkKey: "premium_access",
      idempotencyKey: crypto.randomUUID(),
    };
    const first = await grantPerk(input);
    expect((await grantPerk(input)).id).toBe(first.id);
    expect((await grantPerk({ ...input, actorId: OTHER })).id).not.toBe(first.id);
    expect(await listOwnerAudit()).toHaveLength(2);
    expect(await db.select().from(resolveTransactions)).toEqual([]);
  });

  it("grants a perk as the platform owner and rejects non-owners", async () => {
    vi.stubEnv("RESOLVE_LAUNCH_DATE", "2020-01-01");
    asUser(OWNER);
    const response = await postGrant(currency, crypto.randomUUID());
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      grant: { id: string; account: string; userId?: string; state: string };
    };
    expect(body.grant.account).toBe(encodeAccountRef(MEMBER));
    expect(body.grant.userId).toBeUndefined();
    expect(body.grant.state).toBe("active");
    expect(Object.keys(body.grant).sort()).toEqual(publicGrantFields);

    const [row] = await db.select().from(userPerks).where(eq(userPerks.id, body.grant.id));
    expect(row?.perkKey).toBe("resolve_currency");
    const wallet = await getWallet(MEMBER);
    expect(wallet?.availableBalance).toBe(250);

    asUser(MEMBER);
    const forbidden = await postGrant({
      account: encodeAccountRef(MEMBER),
      perkKey: "premium_access",
      duration: "permanent",
    });
    expect(forbidden.status).toBe(403);
  });

  it("rejects bad account refs and unknown perks on POST", async () => {
    asUser(OWNER);
    const badAccount = await postGrant({
      account: "not-a-ref",
      perkKey: "premium_access",
      duration: "permanent",
    });
    expect(badAccount.status).toBe(400);

    const badPerk = await postGrant({
      account: encodeAccountRef(MEMBER),
      perkKey: "nope",
      duration: "permanent",
    });
    expect(badPerk.status).toBe(400);
  });

  it("gates the owner grant list behind the owner check", async () => {
    asUser(MEMBER);
    const forbidden = await getOwnerPerks(new Request(`${origin}/api/owner/perks`));
    expect(forbidden.status).toBe(403);

    asUser(OWNER);
    const grant = await grantPerk({ userId: MEMBER, perkKey: "ai_features", actorId: OWNER, durationDays: null });
    await revokePerk({ perkId: grant.id, actorId: OWNER });
    await grantPerk({ userId: OTHER, perkKey: "ai_features", actorId: OWNER, durationDays: null });
    const response = await getOwnerPerks(
      new Request(`${origin}/api/owner/perks?account=${encodeAccountRef(MEMBER)}`)
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { catalogue: unknown[]; grants: unknown[] };
    expect(body.catalogue.length).toBe(6);
    expect(body.grants).toMatchObject([
      { id: grant.id, account: encodeAccountRef(MEMBER), userName: "Member Person", state: "revoked" },
    ]);
    expect(Object.keys(body.grants[0] as object).sort()).toEqual([...publicGrantFields, "userEmail", "userName"]);
  });

  it("checks the owner before parsing a grant, listing grants or revoking", async () => {
    for (const [id, status] of [[null, 401], [MEMBER, 403]] as const) {
      asUser(id);
      expect((await postGrant(currency)).status).toBe(status);
      expect((await getOwnerPerks(new Request(`${origin}/api/owner/perks?account=bad`))).status).toBe(status);
      const response = await deleteOwnerPerk(
        new Request(`${origin}/api/owner/perks/missing`, { method: "DELETE" }),
        { params: Promise.resolve({ id: "missing" }) }
      );
      expect(response.status).toBe(status);
    }
    await expectNoGrant();
  });

  it("revokes a grant as the owner", async () => {
    const grant = await grantPerk({
      userId: MEMBER,
      perkKey: "premium_access",
      durationDays: null,
      actorId: OWNER,
    });
    asUser(OWNER);
    const response = await deleteOwnerPerk(
      new Request(`${origin}/api/owner/perks/${grant.id}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "No longer needed" }),
      }),
      { params: Promise.resolve({ id: grant.id }) }
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      grant: { id: string; state: string; account: string; revokeReason: string };
    };
    expect(body.grant.id).toBe(grant.id);
    expect(body.grant.state).toBe("revoked");
    expect(body.grant.account).toBe(encodeAccountRef(MEMBER));
    expect(body.grant.revokeReason).toBe("No longer needed");
    expect(Object.keys(body.grant).sort()).toEqual(publicGrantFields);

    const [row] = await db.select().from(userPerks).where(eq(userPerks.id, grant.id));
    expect(row?.revokedAt).toBeTruthy();
  });

  it("returns only the signed-in member's active perks from the workspace route", async () => {
    const active = await grantPerk({
      userId: MEMBER,
      perkKey: "premium_access",
      durationDays: null,
      reason: "Private note",
      actorId: OWNER,
    });
    const revoked = await grantPerk({
      userId: MEMBER,
      perkKey: "ai_features",
      durationDays: null,
      actorId: OWNER,
    });
    await revokePerk({ perkId: revoked.id, actorId: OWNER });
    await grantPerk({
      userId: OTHER,
      perkKey: "exclusive_themes",
      durationDays: null,
      actorId: OWNER,
    });

    asUser(MEMBER);
    const response = await getWorkspacePerks(new Request(`${origin}/api/workspace/perks`));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      perks: Array<Record<string, unknown>>;
    };
    expect(body.perks).toHaveLength(1);
    const perk = body.perks[0]!;
    expect(Object.keys(perk).sort()).toEqual([
      "description",
      "expiresAt",
      "grantedAt",
      "key",
      "kind",
      "label",
    ]);
    expect(perk.key).toBe("premium_access");
    expect(perk.label).toBe("Premium Access");
    expect(perk.kind).toBe("premium");
    expect(perk.grantedAt).toBe(active.grantedAt);
    expect(perk.expiresAt).toBeNull();
    expect(perk).not.toHaveProperty("grantedBy");
    expect(perk).not.toHaveProperty("reason");
  });
});
