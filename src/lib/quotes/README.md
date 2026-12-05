# Daily quotes

Daymark vendors a curated snapshot of the [QuoteSlate API](https://github.com/Musheer360/QuoteSlate) dataset instead of calling the hosted service at runtime. QuoteSlate is MIT-licensed; its README asks projects to credit the API and to cache or self-host the data for public apps.

- `quotes.json` — generated, do not edit by hand.
- `scripts/import-quotes.mjs` — regenerates `quotes.json` from QuoteSlate's `data/quotes.json`.
- `index.ts` — server-side deterministic selector and dataset metadata.
- `fallback.ts` — small client-safe set for loading/offline states.
- `seed.ts` — shared hashing helpers; used to derive an opaque per-person seed.

Regenerate after updating the QuoteSlate source:

```bash
git clone --depth 1 https://github.com/Musheer360/QuoteSlate.git /tmp/QuoteSlate
node scripts/import-quotes.mjs /tmp/QuoteSlate/data/quotes.json
```

The importer keeps quotes between 30 and 160 characters, normalises whitespace, removes wrapping quotation marks, blocks profanity/violence/self-harm/sexual/substance/shaming terms, excludes `Unknown` and fictional-character authors, and de-duplicates by text. Quotes keep their original QuoteSlate id.

Attribution shown in the app: “Quotes powered by the QuoteSlate API”.
