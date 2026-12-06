# Daily quotes

Daymark vendors a curated snapshot of the [QuoteSlate API](https://github.com/Musheer360/QuoteSlate) dataset instead of calling the hosted service at runtime. QuoteSlate is MIT-licensed; its README asks projects to credit the API and to cache or self-host the data for public apps.

The runtime path is database-backed:

1. `/api/cron/quotes` upserts the vendored snapshot into the `quotes` table daily
   (or run `corepack pnpm db:quotes`).
2. `getDailyQuote` caches one quote per subject + surface + date in `daily_quotes`.
   If migration `0016` was skipped, the repository creates the three additive
   quote tables on first use before seeding.
3. Today uses the account id as the subject and skips that account's quotes
   within 60 days either side of the selected date; landing uses a shared
   `landing` subject and the same no-repeat window.
4. Favourites live in `quote_favorites` and are private to the account.

- `quotes.json` — generated seed data, do not edit by hand.
- `scripts/import-quotes.mjs` — regenerates `quotes.json` from QuoteSlate's `data/quotes.json`.
- `index.ts` — deterministic no-database fallback selector and dataset metadata.
- `fallback.ts` — small client-safe set for loading/offline states.
- `seed.ts` — shared hashing helpers; used to derive an opaque per-person seed.

Regenerate after updating the QuoteSlate source:

```bash
git clone --depth 1 https://github.com/Musheer360/QuoteSlate.git /tmp/QuoteSlate
node scripts/import-quotes.mjs /tmp/QuoteSlate/data/quotes.json
corepack pnpm db:migrate
corepack pnpm db:quotes
```

The importer keeps quotes between 30 and 160 characters, normalises whitespace, removes wrapping quotation marks, blocks profanity/violence/self-harm/sexual/substance/shaming terms, excludes `Unknown` and fictional-character authors, and de-duplicates by text. Quotes keep their original QuoteSlate id.

Attribution shown in the app: “Quotes powered by the QuoteSlate API”.
