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

const userId = "finance-import-dup-test-user";

describe("workbook import re-commit behaviour (characterization)", () => {
  beforeAll(async () => {
    await testState.connection!.db.insert(users).values({
      id: userId, name: "Import dup test", email: "finance-import-dup@example.test",
      emailVerified: false, timezone: "UTC", createdAt: new Date(), updatedAt: new Date(),
    });
  });

  it("re-committing the same file under a new batch currently duplicates rows", async () => {
    // Characterization of current behaviour (audit item 6): import dedupe is
    // scoped to (userId, importBatchId, importRowKey) and every commit mints
    // a fresh batch id, so the same file imported twice lands twice. If the
    // owner approves natural-key deduplication, this test flips.
    const preview = parseFinanceWorkbook(Buffer.from([
      "Date,Income,Food",
      "2026-12-01,100,",
      ",,50",
    ].join("\n")), "review.csv");
    const commit = financeImportCommitSchema.parse({ fileName: preview.fileName, rows: preview.rows });

    await expect(financeRepository.importRows(userId, commit)).resolves.toMatchObject({ imported: 2 });
    await expect(financeRepository.importRows(userId, commit)).resolves.toMatchObject({ imported: 2 });

    const { transactions } = await financeRepository.exportData(userId);
    expect(transactions).toHaveLength(4);
  });
});
