import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";

const migrationsFolder = "drizzle";
const config = { migrationsFolder };

// A running app may already have applied the only statement of a single-ALTER
// migration via its runtime self-heal (0017 week_starts_on, 0026 journal link,
// 0027 focus target_minutes).
// SQLite has no ADD COLUMN IF NOT EXISTS. Reconcile only those known schema
// changes, only when each is next in the journal; never skip other migrations.
async function reconcileAddColumn(client, { tag, columnName, expectedSql, matchesColumn, table = "user_preferences" }) {
  const { rows } = await client.execute(`PRAGMA table_info('${table}')`);
  const column = rows.find((row) => row.name === columnName);
  if (!column) return;

  const { entries } = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8"));
  const index = entries.findIndex((entry) => entry.tag === tag);
  const migrations = readMigrationFiles(config);
  const previous = migrations[index - 1];
  const current = migrations[index];
  if (!previous || !current || current.sql.length !== 1 ||
      current.sql[0].trim() !== expectedSql) {
    throw new Error(`Cannot reconcile ${columnName}: migration ${tag} does not match the known schema change.`);
  }

  const tx = await client.transaction("write");
  try {
    const { rows: history } = await tx.execute('SELECT MAX(created_at) AS latest FROM "__drizzle_migrations"');
    const latest = Number(history[0]?.latest);
    if (latest >= current.folderMillis) return;
    if (latest !== previous.folderMillis) {
      throw new Error(`Cannot reconcile ${columnName}: migration ${entries[index - 1].tag} must be the latest recorded migration.`);
    }
    if (!matchesColumn(column)) {
      throw new Error(`Cannot reconcile ${columnName}: the existing column does not match the expected shape.`);
    }

    await tx.execute({
      sql: 'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)',
      args: [current.hash, current.folderMillis],
    });
    await tx.commit();
    console.log(`Recorded migration ${tag} for the existing ${columnName} column.`);
  } finally {
    tx.close();
  }
}

async function reconcileWeekStart(client) {
  await reconcileAddColumn(client, {
    tag: "0017_special_maestro",
    columnName: "week_starts_on",
    expectedSql: "ALTER TABLE `user_preferences` ADD `week_starts_on` integer DEFAULT 1 NOT NULL;",
    matchesColumn: (column) =>
      String(column.type).toUpperCase() === "INTEGER" && Number(column.notnull) === 1 && String(column.dflt_value) === "1",
  });
}

async function reconcileFocusTargetMinutes(client) {
  await reconcileAddColumn(client, {
    tag: "0027_focus_target_minutes",
    table: "focus_sessions",
    columnName: "target_minutes",
    expectedSql: "ALTER TABLE `focus_sessions` ADD `target_minutes` integer;",
    matchesColumn: (column) =>
      String(column.type).toUpperCase() === "INTEGER" && Number(column.notnull) === 0,
  });
}

async function reconcileJournalFeeling(client) {
  await reconcileAddColumn(client, {
    tag: "0028_journal_feeling",
    table: "journal_entries",
    columnName: "feeling",
    expectedSql: "ALTER TABLE `journal_entries` ADD `feeling` text;",
    matchesColumn: (column) =>
      String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 0,
  });
}

async function reconcileReadingBookPdf(client) {
  const textCol = (column) =>
    String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 0;
  const intCol = (column) =>
    String(column.type).toUpperCase() === "INTEGER" && Number(column.notnull) === 0;
  await reconcileAddColumn(client, {
    tag: "0029_reading_book_pdf_key",
    table: "reading_books",
    columnName: "pdf_key",
    expectedSql: "ALTER TABLE `reading_books` ADD `pdf_key` text;",
    matchesColumn: textCol,
  });
  await reconcileAddColumn(client, {
    tag: "0030_reading_book_pdf_size",
    table: "reading_books",
    columnName: "pdf_size_bytes",
    expectedSql: "ALTER TABLE `reading_books` ADD `pdf_size_bytes` integer;",
    matchesColumn: intCol,
  });
  await reconcileAddColumn(client, {
    tag: "0031_reading_book_pdf_uploaded_at",
    table: "reading_books",
    columnName: "pdf_uploaded_at",
    expectedSql: "ALTER TABLE `reading_books` ADD `pdf_uploaded_at` integer;",
    matchesColumn: intCol,
  });
}

async function reconcileReadingBookCover(client) {
  const { rows } = await client.execute("PRAGMA table_info('reading_books')");
  const coverKey = rows.find((row) => row.name === "cover_key");
  const coverUploadedAt = rows.find((row) => row.name === "cover_uploaded_at");
  if (!coverKey || !coverUploadedAt) return;

  const { entries } = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8"));
  const index = entries.findIndex((entry) => entry.tag === "0034_reading_book_cover_key");
  const migrations = readMigrationFiles(config);
  const previous = migrations[index - 1];
  const current = migrations[index];
  if (
    !previous ||
    !current ||
    current.sql.length !== 2 ||
    current.sql[0].trim() !== "ALTER TABLE `reading_books` ADD `cover_key` text;" ||
    current.sql[1].trim() !== "ALTER TABLE `reading_books` ADD `cover_uploaded_at` integer;"
  ) {
    throw new Error("Cannot reconcile cover_key: migration 0034_reading_book_cover_key does not match the known schema change.");
  }

  const textCol = (column) =>
    String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 0;
  const intCol = (column) =>
    String(column.type).toUpperCase() === "INTEGER" && Number(column.notnull) === 0;
  if (!textCol(coverKey) || !intCol(coverUploadedAt)) {
    throw new Error("Cannot reconcile cover_key: existing cover columns do not match the expected shape.");
  }

  // Ensure __drizzle_migrations exists and check where the journal currently stands.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    )
  `);
  const { rows: history } = await client.execute('SELECT MAX(created_at) AS latest FROM "__drizzle_migrations"');
  let latest = Number(history[0]?.latest || 0);
  if (latest >= current.folderMillis) return;

  // Apply any pending migrations strictly before 0034 (e.g. 0032, 0033) first,
  // because runtime self-heal on reading_books can add 0034's columns before 0032–0033 run.
  for (let i = 0; i < index; i += 1) {
    const pending = migrations[i];
    if (latest >= pending.folderMillis) continue;
    const tx = await client.transaction("write");
    try {
      for (const stmt of pending.sql) {
        if (stmt.trim()) await tx.execute(stmt);
      }
      await tx.execute({
        sql: 'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)',
        args: [pending.hash, pending.folderMillis],
      });
      await tx.commit();
      latest = pending.folderMillis;
      console.log(`Applied migration ${entries[i].tag}.`);
    } finally {
      tx.close();
    }
  }

  if (latest !== previous.folderMillis) {
    throw new Error(`Cannot reconcile cover_key: migration ${entries[index - 1].tag} must be the latest recorded migration.`);
  }

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: 'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)',
      args: [current.hash, current.folderMillis],
    });
    await tx.commit();
    console.log("Recorded migration 0034_reading_book_cover_key for the existing cover columns.");
  } finally {
    tx.close();
  }
}

async function reconcileJournalHabitLink(client) {
  await reconcileAddColumn(client, {
    tag: "0026_journal_habit_link",
    columnName: "journal_habit_id",
    expectedSql:
      "ALTER TABLE `user_preferences` ADD `journal_habit_id` text REFERENCES `habits`(`id`) ON DELETE SET NULL;",
    matchesColumn: (column) =>
      String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 0,
  });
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
    await reconcileJournalHabitLink(client);
    await reconcileFocusTargetMinutes(client);
    await reconcileJournalFeeling(client);
    await reconcileReadingBookPdf(client);
    await reconcileReadingBookCover(client);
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
