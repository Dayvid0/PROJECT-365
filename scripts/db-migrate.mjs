import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";

const migrationsFolder = "drizzle";
const config = { migrationsFolder };

// A running app may already have applied the only statement in migration 0017.
// SQLite has no ADD COLUMN IF NOT EXISTS. Reconcile only that known schema
// change, only when it is next in the journal; never skip other migrations.
async function reconcileWeekStart(client) {
  const { rows } = await client.execute("PRAGMA table_info('user_preferences')");
  const column = rows.find((row) => row.name === "week_starts_on");
  if (!column) return;

  const { entries } = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8"));
  const index = entries.findIndex(({ tag }) => tag === "0017_special_maestro");
  const migrations = readMigrationFiles(config);
  const previous = migrations[index - 1];
  const current = migrations[index];
  if (!previous || !current || current.sql.length !== 1 ||
      current.sql[0].trim() !== "ALTER TABLE `user_preferences` ADD `week_starts_on` integer DEFAULT 1 NOT NULL;") {
    throw new Error("Cannot reconcile week start: migration 0017 does not match the known schema change.");
  }

  const tx = await client.transaction("write");
  try {
    const { rows: history } = await tx.execute('SELECT MAX(created_at) AS latest FROM "__drizzle_migrations"');
    const latest = Number(history[0]?.latest);
    if (latest >= current.folderMillis) return;
    if (latest !== previous.folderMillis) {
      throw new Error("Cannot reconcile week start: migration 0016 must be the latest recorded migration.");
    }
    if (String(column.type).toUpperCase() !== "INTEGER" || Number(column.notnull) !== 1 || String(column.dflt_value) !== "1") {
      throw new Error("Cannot reconcile week start: the existing column does not match INTEGER NOT NULL DEFAULT 1.");
    }

    await tx.execute({
      sql: 'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)',
      args: [current.hash, current.folderMillis],
    });
    await tx.commit();
    console.log("Recorded migration 0017 for the existing week-start column.");
  } finally {
    tx.close();
  }
}

async function main() {
  const envFile = [".env.local", ".env"].find(existsSync);
  if (envFile) process.loadEnvFile(envFile);
  const client = createClient({
    url: process.env.TURSO_DATABASE_URL || "file:local.db",
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  });
  try {
    await reconcileWeekStart(client);
    await migrate(drizzle(client), config);
    console.log("Database migrations are up to date.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("Database migration failed:", error.message);
  process.exitCode = 1;
});
