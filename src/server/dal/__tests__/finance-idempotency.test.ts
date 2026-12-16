import { beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  connection: null as Awaited<ReturnType<typeof import("@/server/db/client")["createDbConnection"]>> | null,
}));

vi.mock("@/server/db", async () => {
  const nodeFs = await import("node:fs");
  const nodePath = await import("node:path");
  const { createDbConnection } = await import("@/server/db/client");

  const connection = createDbConnection({ url: ":memory:" });
  const migrationsDir = nodePath.resolve(process.cwd(), "drizzle");
  const migrations = nodeFs.readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const migration of migrations) {
    const sql = nodeFs.readFileSync(nodePath.join(migrationsDir, migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (!trimmed || trimmed.includes("ALTER COLUMN")) continue;
      await connection.client.execute(trimmed);
    }
  }
  await connection.enableForeignKeys();
  testState.connection = connection;

  return {
    db: connection.db,
    dbConnection: connection,
    libsqlClient: connection.client,
    createDbConnection,
  };
});

import { createFinanceAccountSchema, createFinanceTransactionSchema } from "@/domain/finance/validation";
import { users } from "@/server/db/schema";
import { financeRepository } from "../finance-repository";

const userA = "idempotency-user-a";
const userB = "idempotency-user-b";

function txData(accountId: string, overrides: Record<string, unknown> = {}) {
  return createFinanceTransactionSchema.parse({
    accountId,
    type: "expense",
    amount: 100,
    occurredOn: "2026-12-08",
    datePrecision: "day",
    description: "Idempotency probe",
    ...overrides,
  });
}

async function countTransactions(userId: string, description = "Idempotency probe") {
  const bootstrap = await financeRepository.getBootstrap(userId);
  return bootstrap.transactions.filter((t) => t.description === description).length;
}

describe("finance transaction idempotency", () => {
  let accountA = "";
  let accountB = "";

  beforeAll(async () => {
    await testState.connection!.db.insert(users).values([
      { id: userA, name: userA, email: `${userA}@example.test`, createdAt: new Date(), updatedAt: new Date() },
      { id: userB, name: userB, email: `${userB}@example.test`, createdAt: new Date(), updatedAt: new Date() },
    ]);
    accountA = (await financeRepository.create(userA, "accounts", createFinanceAccountSchema.parse({ name: "A cash", type: "cash", openingBalance: 1000 }))).id;
    accountB = (await financeRepository.create(userB, "accounts", createFinanceAccountSchema.parse({ name: "B cash", type: "cash", openingBalance: 1000 }))).id;
  });

  it("sequential duplicate submissions with the same key create exactly one row", async () => {
    const key = "seq-key-0001";
    const first = await financeRepository.create(userA, "transactions", txData(accountA), { idempotencyKey: key });
    const second = await financeRepository.create(userA, "transactions", txData(accountA), { idempotencyKey: key });
    expect(second.id).toBe(first.id);
    expect(second.replayed).toBe(true);
    expect(await countTransactions(userA)).toBe(1);
  });

  it("a racing winner that already committed is returned as a replay", async () => {
    // In-memory libsql serializes onto one connection, so true parallel
    // transactions cannot run here; the committed-winner path (unique-index
    // catch in production, pre-check here) is what matters. Simulate the
    // winner by creating the row first with the same key.
    const key = "conc-key-001";
    const winner = await financeRepository.create(userA, "transactions", txData(accountA, { description: "Concurrent probe" }), { idempotencyKey: key });
    const results = [];
    for (let i = 0; i < 5; i++) {
      results.push(await financeRepository.create(userA, "transactions", txData(accountA, { description: "Concurrent probe" }), { idempotencyKey: key }));
    }
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.every((r) => r.id === winner.id && r.replayed)).toBe(true);
    expect(await countTransactions(userA, "Concurrent probe")).toBe(1);
  });

  it("same key with a different payload is rejected with 409", async () => {
    const key = "conflict-key-1";
    await financeRepository.create(userA, "transactions", txData(accountA, { description: "Conflict probe" }), { idempotencyKey: key });
    await expect(
      financeRepository.create(userA, "transactions", txData(accountA, { description: "Different payload", amount: 200 }), { idempotencyKey: key })
    ).rejects.toMatchObject({ statusCode: 409, code: "IDEMPOTENCY_KEY_REUSE" });
    expect(await countTransactions(userA, "Conflict probe")).toBe(1);
  });

  it("requests without a key still work during the grace period", async () => {
    const a = await financeRepository.create(userA, "transactions", txData(accountA, { description: "Grace probe" }));
    const b = await financeRepository.create(userA, "transactions", txData(accountA, { description: "Grace probe" }));
    expect(a.id).not.toBe(b.id);
    expect(await countTransactions(userA, "Grace probe")).toBe(2);
  });

  it("two users using the same key do not collide", async () => {
    const key = "shared-key-001";
    const a = await financeRepository.create(userA, "transactions", txData(accountA, { description: "Shared key A" }), { idempotencyKey: key });
    const b = await financeRepository.create(userB, "transactions", txData(accountB, { description: "Shared key B" }), { idempotencyKey: key });
    expect(a.id).not.toBe(b.id);
    expect(b.replayed).toBeUndefined();
    expect(await countTransactions(userA, "Shared key A")).toBe(1);
    expect(await countTransactions(userB, "Shared key B")).toBe(1);
  });
});
