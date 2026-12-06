import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({ cleanUp: async () => {} }));

vi.mock("@/server/db", async () => {
  const { mkdtemp, readdir, readFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createDbConnection } = await import("@/server/db/client");
  const directory = await mkdtemp(join(tmpdir(), "daymark-preferences-"));
  const connection = createDbConnection({ url: `file:${join(directory, "test.db")}` });
  testState.cleanUp = async () => {
    connection.client.close();
    await rm(directory, { recursive: true });
  };
  for (const migration of (await readdir("drizzle")).filter((file) => file.endsWith(".sql"))) {
    const migrationNumber = Number(migration.slice(0, 4));
    if (migrationNumber >= 17) continue; // Simulate a database that predates migration 0017.
    const sql = await readFile(join("drizzle", migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim()) await connection.client.execute(statement);
    }
  }
  await connection.enableForeignKeys();
  return { db: connection.db };
});

import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { workspaceRepository } from "../workspace-repository";

describe("user preferences schema bootstrap", () => {
  beforeAll(async () => {
    await db.insert(users).values({
      id: "week-start-account",
      name: "Week Start QA",
      email: "week-start-account@example.test",
      timezone: "UTC",
    });
  });

  afterAll(async () => {
    await testState.cleanUp();
  });

  it("self-heals the week start preference column and persists the choice", async () => {
    const profile = await workspaceRepository.getProfile("week-start-account");
    expect(profile.weekStartsOn).toBe(1);

    const saved = await workspaceRepository.updatePreferences("week-start-account", {
      weekStartsOn: 0,
    });
    expect(saved.weekStartsOn).toBe(0);

    const sundayStart = await workspaceRepository.getProfile("week-start-account");
    expect(sundayStart.weekStartsOn).toBe(0);

    const mondayStart = await workspaceRepository.updatePreferences("week-start-account", {
      weekStartsOn: 1,
    });
    expect(mondayStart.weekStartsOn).toBe(1);
  });
});
