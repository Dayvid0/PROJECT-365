/**
 * One-off quote sync. The daily Vercel cron does the same thing, but this is
 * handy after applying the migration or seeding a fresh local database:
 *
 *   node --env-file-if-exists=.env.local --import tsx scripts/sync-quotes.ts
 */
import { syncQuotes } from "../src/server/dal/quote-repository";

async function main() {
  const result = await syncQuotes();
  console.log(
    `[quotes] synced ${result.upserted} of ${result.total} curated quotes into the database.`
  );
}

main().catch((error) => {
  console.error("[quotes] sync failed:", error);
  process.exitCode = 1;
});
