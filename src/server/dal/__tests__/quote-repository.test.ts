import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuoteRecord } from "@/lib/quotes/types";

const testState = vi.hoisted(() => ({ cleanUp: async () => {} }));

vi.mock("@/server/db", async () => {
  const { mkdtemp, readdir, readFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createDbConnection } = await import("@/server/db/client");
  const directory = await mkdtemp(join(tmpdir(), "daymark-quotes-"));
  const connection = createDbConnection({ url: `file:${join(directory, "test.db")}` });
  testState.cleanUp = async () => {
    connection.client.close();
    await rm(directory, { recursive: true });
  };

  for (const migration of (await readdir("drizzle")).filter((file) => file.endsWith(".sql")).sort()) {
    const sql = await readFile(join("drizzle", migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim() && !statement.includes("ALTER COLUMN")) {
        await connection.client.execute(statement);
      }
    }
  }
  await connection.enableForeignKeys();
  return { db: connection.db };
});

import { db } from "@/server/db";
import { dailyQuotes, quoteFavorites, quotes, users } from "@/server/db/schema";
import {
  addQuoteFavorite,
  getDailyQuote,
  listFavoriteQuotes,
  QUOTE_REPEAT_WINDOW_DAYS,
  removeQuoteFavorite,
  syncQuotes,
} from "../quote-repository";

const USER = "quote-user";

const TEST_QUOTES: QuoteRecord[] = Array.from({ length: 30 }, (_, index) => ({
  id: index + 1,
  text: `A calm test quote number ${index + 1} that is long enough to be useful.`,
  author: `Author ${index + 1}`,
  tags: ["wisdom", "growth"],
}));

function dateAfter(days: number): string {
  const date = new Date("2026-01-01T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

describe("DB-backed daily quotes", () => {
  beforeAll(async () => {
    await db.insert(users).values({
      id: USER,
      name: "Quote tester",
      email: "quote@example.test",
    });
  });

  beforeEach(async () => {
    await db.delete(quoteFavorites);
    await db.delete(dailyQuotes);
    await db.delete(quotes);
    await syncQuotes(TEST_QUOTES);
  });

  afterAll(async () => {
    await testState.cleanUp();
  });

  it("syncs the curated snapshot idempotently", async () => {
    const first = await syncQuotes(TEST_QUOTES);
    const second = await syncQuotes(TEST_QUOTES);
    const rows = await db.select({ id: quotes.id }).from(quotes);

    expect(first).toEqual({ total: 30, upserted: 30 });
    expect(second).toEqual({ total: 30, upserted: 30 });
    expect(rows).toHaveLength(30);
  });

  it("caches one quote per subject, surface, and day", async () => {
    const first = await getDailyQuote({ subject: USER, surface: "today", date: "2026-01-01" });
    const second = await getDailyQuote({ subject: USER, surface: "today", date: "2026-01-01" });
    const cached = await db.select({ quoteId: dailyQuotes.quoteId }).from(dailyQuotes);

    expect(second).toEqual(first);
    expect(cached).toHaveLength(1);
    expect(first.source).toBe("QuoteSlate");
    expect(first.attribution).toContain("QuoteSlate");
  });

  it("does not repeat a quote inside the rotation window", async () => {
    const seen = new Set<number>();
    const days = Math.min(30, QUOTE_REPEAT_WINDOW_DAYS);

    for (let day = 0; day < days; day += 1) {
      const quote = await getDailyQuote({
        subject: USER,
        surface: "today",
        date: dateAfter(day),
      });
      expect(quote.id).not.toBeNull();
      expect(seen.has(quote.id!)).toBe(false);
      seen.add(quote.id!);
    }
  });

  it("gives landing a shared quote that is stable for the same day", async () => {
    const first = await getDailyQuote({
      subject: "landing",
      surface: "landing",
      date: "2026-02-14",
    });
    const second = await getDailyQuote({
      subject: "landing",
      surface: "landing",
      date: "2026-02-14",
    });

    expect(second).toEqual(first);
    expect(first.surface).toBe("landing");
  });

  it("saves, lists, and removes private favourites", async () => {
    await addQuoteFavorite(USER, 3);
    await addQuoteFavorite(USER, 3); // idempotent
    await addQuoteFavorite(USER, 7);

    const saved = await listFavoriteQuotes(USER);
    expect(saved.map((quote) => quote.id).sort((a, b) => a - b)).toEqual([3, 7]);
    expect(saved[0]?.savedAt).toBeTypeOf("string");

    await removeQuoteFavorite(USER, 3);
    expect((await listFavoriteQuotes(USER)).map((quote) => quote.id)).toEqual([7]);
  });
});
