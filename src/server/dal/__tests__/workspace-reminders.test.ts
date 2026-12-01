import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({ cleanUp: async () => {} }));

vi.mock("@/server/db", async () => {
  const { mkdtemp, readdir, readFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createDbConnection } = await import("@/server/db/client");
  const directory = await mkdtemp(join(tmpdir(), "daymark-reminders-"));
  const connection = createDbConnection({ url: `file:${join(directory, "test.db")}` });
  testState.cleanUp = async () => {
    connection.client.close();
    await rm(directory, { recursive: true });
  };

  for (const migration of (await readdir("drizzle")).filter((file) => file.endsWith(".sql")).sort()) {
    const sql = await readFile(join("drizzle", migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      // The test uses local SQLite, which does not support Turso's ALTER COLUMN.
      if (statement.trim() && !statement.includes("ALTER COLUMN")) await connection.client.execute(statement);
    }
  }
  await connection.enableForeignKeys();
  return { db: connection.db };
});

import { db } from "@/server/db";
import { habits, userPreferences, users } from "@/server/db/schema";
import { workspaceRepository } from "../workspace-repository";

describe("habit reminders", () => {
  beforeAll(async () => {
    await db.insert(users).values({
      id: "reminder-account",
      name: "Reminder QA",
      email: "reminder-account@example.test",
      timezone: "Africa/Kampala",
    });
    await db.insert(habits).values({
      id: "reminder-habit",
      userId: "reminder-account",
      name: "Reminder habit",
      isActive: true,
      category: "health",
      color: "#8bc34a",
    });
    await db.insert(userPreferences).values({ userId: "reminder-account", remindersEnabled: false });
  });

  afterAll(async () => {
    await testState.cleanUp();
  });

  it("turns the account reminder switch on when an enabled habit reminder is saved", async () => {
    const saved = await workspaceRepository.upsertReminder("reminder-account", "reminder-habit", {
      enabled: true,
      time: "09:00",
      weekdays: [],
      snoozeMinutes: 10,
      stopAfterCompletion: true,
    });

    expect(saved.enabled).toBe(true);
    const profile = await workspaceRepository.getProfile("reminder-account");
    expect(profile.remindersEnabled).toBe(true);
  });
});
