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

import { parseFinanceWorkbook } from "@/domain/finance/import";
import { financeImportCommitSchema } from "@/domain/finance/validation";
import { users } from "@/server/db/schema";
import { financeRepository } from "../finance-repository";

const userId = "finance-import-dedupe-test-user";

function workbook(rows: string[]) {
  const preview = parseFinanceWorkbook(Buffer.from([
    "Date,Income,Food",
    ...rows,
  ].join("\n")), "review.csv");
  return financeImportCommitSchema.parse({ fileName: preview.fileName, fileHash: preview.fileHash, rows: preview.rows });
}

describe("workbook import deduplication (Option C)", () => {
  beforeAll(async () => {
    await testState.connection!.db.insert(users).values({
      id: userId, name: "Import dedupe test", email: "finance-import-dedupe@example.test",
      emailVerified: false, timezone: "UTC", createdAt: new Date(), updatedAt: new Date(),
    });
  });

  it("blocks an exact re-import (same file hash) without confirmation, and adds nothing", async () => {
    const commit = workbook(["2026-12-01,100,", ",,50"]);
    await expect(financeRepository.importRows(userId, commit)).resolves.toMatchObject({ imported: 2 });
    const before = (await financeRepository.exportData(userId)).transactions.length;

    await expect(financeRepository.importRows(userId, commit))
      .rejects.toMatchObject({ statusCode: 409, code: "EXACT_DUPLICATE_IMPORT" });
    expect((await financeRepository.exportData(userId)).transactions.length).toBe(before);
  });

  it("allows the exact re-import with explicit confirmation", async () => {
    const commit = workbook(["2026-12-01,100,", ",,50"]);
    const res = await financeRepository.importRows(userId, { ...commit, confirmExactDuplicate: true });
    expect(res.imported).toBe(2);
    expect((await financeRepository.exportData(userId)).transactions).toHaveLength(4);
  });

  it("flags suspected duplicates by natural key across different files without rejecting them", async () => {
    const other = workbook(["2026-12-01,100,", ",,75"]);
    const res = await financeRepository.importRows(userId, other);
    expect(res.imported).toBe(2);
    expect(res.suspectedDuplicates).toHaveLength(1);
    expect(res.suspectedDuplicates[0]).toMatchObject({ type: "income", amount: 100, occurredOn: "2026-12-01" });
    expect((await financeRepository.exportData(userId)).transactions).toHaveLength(6);
  });

  it("imports without a file hash still work (legacy clients)", async () => {
    const preview = parseFinanceWorkbook(Buffer.from([
      "Date,Income,Food",
      "2026-12-03,42,",
    ].join("\n")), "legacy.csv");
    const commit = financeImportCommitSchema.parse({ fileName: preview.fileName, rows: preview.rows });
    const res = await financeRepository.importRows(userId, commit);
    expect(res.imported).toBe(1);
    expect(res.suspectedDuplicates).toHaveLength(0);
  });
});
