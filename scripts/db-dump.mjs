#!/usr/bin/env node
/**
 * Full-database JSON dump (all tables, all rows) for backup/migration.
 *
 * Usage:
 *   node scripts/db-dump.mjs [output.json]
 *
 * Reads TURSO_DATABASE_URL / TURSO_AUTH_TOKEN from .env.local / .env.
 * Works for local file databases (file:...) and hosted Turso/libSQL
 * databases (libsql://...) alike. Output is a single JSON document:
 * { exportedAt, tables: { <table>: [row, ...] } }.
 * Treat the output as sensitive: it contains every account's data,
 * including password hashes in `accounts`/`sessions` rows.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const cwd = process.cwd();
for (const f of [".env.local", ".env"]) {
  const p = path.join(cwd, f);
  if (fs.existsSync(p)) process.loadEnvFile(p);
}

const url = process.env.TURSO_DATABASE_URL || "file:local.db";
const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
const client = createClient({ url, authToken });

const out = path.resolve(cwd, process.argv[2] || `.backups/daymark-dump-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });

const tablesResult = await client.execute(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
);
const tables = {};
let totalRows = 0;
for (const row of tablesResult.rows) {
  const name = String(row.name);
  const result = await client.execute(`SELECT * FROM "${name}"`);
  const normalized = result.rows.map((r) => {
    const obj = {};
    for (const [key, value] of Object.entries(r)) {
      obj[key] = typeof value === "bigint" ? Number(value) : value;
    }
    return obj;
  });
  tables[name] = normalized;
  totalRows += normalized.length;
}

fs.writeFileSync(out, JSON.stringify({ exportedAt: new Date().toISOString(), tables }, null, 2));
console.log(`${out} (${Object.keys(tables).length} tables, ${totalRows} rows)`);
