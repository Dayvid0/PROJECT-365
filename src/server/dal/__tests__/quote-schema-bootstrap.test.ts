import { afterAll, describe, expect, it, vi } from "vitest";
import type { QuoteRecord } from "@/lib/quotes/types";

const testState = vi.hoisted(() => ({ cleanUp: async () => {} }));

vi.mock("@/server/db", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createDbConnection } = await import("@/server/db/client");
  const directory = await mkdtemp(join(tmpdir(), "daymark-quote-bootstrap-"));
  const connection = createDbConnection({ url: `file:${join(directory, "test.db")}` });
  testState.cleanUp = async () => {
    connection.client.close();
    await rm(directory, { recursive: true });
  };
  await connection.enableForeignKeys();
  return { db: connection.db };
});

import { db } from "@/server/db";
import { getDailyQuote, syncQuotes } from "../quote-repository";

const TEST_QUOTES: QuoteRecord[] = Array.from({ length: 5 }, (_, index) => ({
  id: index + 1,
  text: `A bootstrapped quote number ${index + 1} that is long enough to be useful.`,
  author: `Author ${index + 1}`,
  tags: ["wisdom", "growth"],
}));

describe("quote schema bootstrap", () => {
  afterAll(async () => {
    await testState.cleanUp();
  });

  it("creates the quote tables when migration 0016 was skipped", async () => {
    await syncQuotes(TEST_QUOTES);

    const tables = await db.run(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('quotes', 'daily_quotes', 'quote_favorites')"
    );
    expect(tables.rows).toHaveLength(3);

    const quote = await getDailyQuote({
      subject: "landing",
      surface: "landing",
      date: "2026-01-01",
    });
    expect(quote.id).not.toBeNull();
    expect(quote.source).toBe("QuoteSlate");
  });
});
