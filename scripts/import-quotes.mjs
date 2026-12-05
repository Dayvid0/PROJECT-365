#!/usr/bin/env node
/**
 * Build Daymark's vendored quote snapshot from QuoteSlate.
 *
 * QuoteSlate (https://github.com/Musheer360/QuoteSlate, MIT) publishes its
 * dataset as `data/quotes.json`. We copy a curated subset into the repo so the
 * landing page and Today screen never depend on a live third-party request.
 *
 * Usage:
 *   node scripts/import-quotes.mjs /path/to/QuoteSlate/data/quotes.json
 *   QUOTESLATE_SOURCE=/path/to/quotes.json node scripts/import-quotes.mjs
 *
 * The output is deterministic for a given input: quotes keep their QuoteSlate
 * id, are normalised, filtered, de-duplicated, and sorted by id.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
const OUTPUT = resolve(REPO_ROOT, "src/lib/quotes/quotes.json");

const MIN_LENGTH = 30;
const MAX_LENGTH = 160;

const sourcePath =
  process.argv[2] ?? process.env.QUOTESLATE_SOURCE ?? "";

if (!sourcePath) {
  console.error(
    "Usage: node scripts/import-quotes.mjs <QuoteSlate data/quotes.json>\n" +
      "   or: QUOTESLATE_SOURCE=<path> node scripts/import-quotes.mjs"
  );
  process.exit(1);
}

/** Characters and voices that do not fit an honest, attributed daily quote. */
const EXCLUDED_AUTHORS = new Set(
  [
    "unknown",
    "anonymous character",
    "yoda",
    "darth vader",
    "batman",
    "superman",
    "spider-man",
    "gandalf",
    "tyrion lannister",
    "sherlock holmes",
    "the joker",
    "alucard",
    "archer",
    "alibaba saluja",
    "himura kenshin",
    "naruto uzumaki",
    "monkey d. luffy",
    "edward elric",
    "levi ackerman",
    "eren yeager",
    "goku",
    "vegeta",
    "saitama",
    "lelouch lamperouge",
    "light yagami",
    "itachi uchiha",
    "kakashi hatake",
    "sasuke uchiha",
    "madara uchiha",
  ].map((name) => name.toLowerCase())
);

/**
 * Block profanity, violence, self-harm, sexual content, substances, and
 * shaming. Religious vocabulary is intentionally allowed: the Spiritual pillar
 * is part of the product, and a mention of faith is not a safety problem.
 */
const BLOCKED_TERMS = new RegExp(
  String.raw`\b(kill|killing|killed|murder|murdered|suicide|suicidal|self[- ]harm|death|die|died|dying|corpse|hate|hatred|stupid|idiot|idiots|moron|damn|hell|sex|sexual|porn|pornography|drunk|drunkard|drug|drugs|cocaine|heroin|gun|guns|shoot|shooting|war|warfare|violence|violent|rape|raped|slave|slavery|slaves|fat|ugly|lazy|worthless|inferior|disgusting|shameful)\b`,
  "i"
);

const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g;
const WHITESPACE = /\s+/g;

function normalizeText(raw) {
  let text = String(raw ?? "")
    .replace(INVISIBLE, " ")
    .replace(/\u00a0/g, " ")
    .replace(WHITESPACE, " ")
    .trim();

  // Drop wrapping quotation marks; the UI supplies its own typographic quotes.
  text = text.replace(/^["'\u201c\u2018]+/, "").replace(/["'\u201d\u2019]+$/, "");
  text = text.replace(WHITESPACE, " ").trim();
  return text;
}

function normalizeAuthor(raw) {
  return String(raw ?? "").replace(WHITESPACE, " ").trim();
}

function isUsable(quote) {
  if (typeof quote?.id !== "number" || !Number.isFinite(quote.id)) return false;
  const text = normalizeText(quote.quote);
  const author = normalizeAuthor(quote.author);

  if (text.length < MIN_LENGTH || text.length > MAX_LENGTH) return false;
  if (!author) return false;
  if (EXCLUDED_AUTHORS.has(author.toLowerCase())) return false;
  if (BLOCKED_TERMS.test(text)) return false;
  if (/https?:\/\/|www\./i.test(text)) return false;
  if (!/[a-zA-Z]/.test(text)) return false;
  // Reject raw markup / template fragments rather than shipping broken copy.
  if (/[<>{}]/.test(text)) return false;

  return true;
}

function readSource(path) {
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("QuoteSlate source must be a JSON array.");
  }
  return parsed;
}

function curate(rows) {
  const seen = new Set();
  const quotes = [];

  for (const row of rows) {
    if (!isUsable(row)) continue;

    const text = normalizeText(row.quote);
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const tags = Array.isArray(row.tags)
      ? [...new Set(row.tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean))].sort()
      : [];

    quotes.push({
      id: row.id,
      text,
      author: normalizeAuthor(row.author),
      tags,
    });
  }

  quotes.sort((a, b) => a.id - b.id);
  return quotes;
}

const sourceRows = readSource(sourcePath);
const quotes = curate(sourceRows);

if (quotes.length === 0) {
  throw new Error("Curation produced zero quotes; check the source file.");
}

const payload = {
  source: "QuoteSlate",
  sourceUrl: "https://github.com/Musheer360/QuoteSlate",
  license: "MIT",
  attribution: "Quotes powered by the QuoteSlate API",
  inputCount: sourceRows.length,
  count: quotes.length,
  quotes,
};

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

console.log(
  `Wrote ${quotes.length} quotes (from ${sourceRows.length}) to ${OUTPUT}`
);
