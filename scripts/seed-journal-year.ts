/**
 * Development-only seed for the Journal Redesign: 365 days of realistic
 * private journal entries for one user.
 *
 * Guard rails:
 *   - refuses to run when NODE_ENV=production
 *   - requires --confirm-dev
 *   - refuses remote databases unless --allow-remote-dev is passed
 *
 * Usage:
 *   TURSO_DATABASE_URL="file:local.db" corepack pnpm exec tsx \
 *     scripts/seed-journal-year.ts --email you@example.com --confirm-dev
 *
 * Optional flags: --user-id <id>, --allow-remote-dev.
 * Never logs entry bodies, titles, or tags.
 */
import { existsSync } from "node:fs";
import { createClient } from "@libsql/client";
import { ulid } from "ulidx";
import {
  JOURNAL_FEELINGS,
  JOURNAL_INFLUENCES,
  type JournalFeeling,
  type JournalInfluence,
} from "../src/domain/journal";
import {
  countWords,
  deriveJournalTitle,
  normalizeJournalTags,
  stripMarkdownToPlain,
} from "../src/domain/journal-utils";

const DAY_MS = 86_400_000;
const args = process.argv.slice(2);

function fail(message: string): never {
  console.error(`[seed-journal-year] ${message}`);
  process.exit(1);
}

function readFlag(name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === name) {
      const next = args[i + 1];
      return next && !next.startsWith("--") ? next : "";
    }
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

if (process.env.NODE_ENV === "production") {
  fail("Refusing to seed journal data when NODE_ENV=production.");
}
if (!args.includes("--confirm-dev")) {
  fail("Refusing to run without --confirm-dev.");
}

if (!process.env.TURSO_DATABASE_URL) {
  for (const envFile of [".env.local", ".env"]) {
    if (existsSync(envFile)) {
      process.loadEnvFile(envFile);
      break;
    }
  }
}

const databaseUrl = process.env.TURSO_DATABASE_URL || "file:local.db";
const allowRemote = args.includes("--allow-remote-dev");
if (/^(libsql|https?|wss?):/i.test(databaseUrl) && !allowRemote) {
  fail("Refusing a remote database URL without --allow-remote-dev.");
}

const email = readFlag("--email") || undefined;
const explicitUserId = readFlag("--user-id") || undefined;
if (!email && !explicitUserId) {
  fail("Pass --email <email> or --user-id <id>.");
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function addDaysKey(key: string, delta: number): string {
  const [year, month, day] = key.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day) + delta * DAY_MS);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(
    date.getUTCDate()
  ).padStart(2, "0")}`;
}

function dateKeyToUtcMs(key: string, hour = 20): number {
  const [year, month, day] = key.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day, hour, 0, 0);
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

function shuffle<T>(rng: () => number, items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i]!, copy[j]!] = [copy[j]!, copy[i]!];
  }
  return copy;
}

const SENTENCES = [
  "Today felt a little softer than I expected, and I was glad I slowed down to notice it.",
  "I woke up tired but found a small rhythm once I got moving.",
  "There was a quiet moment in the afternoon that I want to remember.",
  "I spent some time outside and the fresh air helped clear my head.",
  "Work kept pulling at my attention, so I wrote down the one thing that mattered most.",
  "A short conversation with someone I trust made the day feel lighter.",
  "I noticed I was being hard on myself, and I tried to speak more kindly instead.",
  "The morning was busy, but I managed to pause for a proper cup of tea.",
  "I made progress on something that has been sitting on my list for a while.",
  "I felt scattered for a bit, then a short walk helped me settle back in.",
  "Something small went wrong, and I let myself feel disappointed before moving on.",
  "I laughed at something silly and it broke the tension I had been carrying.",
  "I spent too long scrolling, but I caught myself and put the phone away.",
  "Tonight I want to go to bed a little earlier and let the day close gently.",
  "I am grateful for the people who check in on me without being asked.",
  "I felt proud of how I handled a tricky moment with patience.",
  "My energy dipped in the early evening, so I kept things simple after that.",
  "I wrote a few lines about what I want tomorrow to feel like.",
  "The day was ordinary in a comforting way, and that was enough.",
  "I noticed how much calmer I feel when I take a few slow breaths before starting.",
  "I finished a task I had been avoiding, and the relief was bigger than I expected.",
  "A small act of kindness from a stranger stayed with me today.",
  "I am learning to leave a little space in my plans for rest.",
  "The weather changed my mood more than I wanted to admit, so I adjusted my pace.",
  "I checked in with a friend and realized I needed the conversation too.",
  "I spent a few minutes tidying my space and felt my mind settle with it.",
  "I tried to focus on what went well instead of replaying what did not.",
  "I needed more water and a proper lunch, and things improved once I had them.",
  "I felt hopeful about a small step I took toward a longer-term goal.",
  "The evening was quiet, and I used it to write and reflect.",
];

const ONE_LINE_SENTENCES = [
  "A quiet day, mostly gentle and slow.",
  "Tired tonight, but grateful for a calm afternoon.",
  "Good progress on one small thing, and that is enough.",
  "A little anxious this morning, steadier by the evening.",
  "Time outside made the whole day feel better.",
  "I rested more than I planned, and I needed it.",
  "A warm chat with a friend lifted my mood.",
  "Feeling hopeful about tomorrow.",
  "Low energy today, so I kept things simple.",
  "Noted what drained me and let it go.",
];

const TITLE_POOL = [
  "A quiet morning",
  "Small steps",
  "Finding a rhythm",
  "A softer afternoon",
  "Slowing down",
  "Good enough today",
  "Clearing my head",
  "One thing at a time",
  "A gentle reset",
  "Notes from today",
];

const TAG_POOL = [
  "reflection",
  "work",
  "family",
  "friends",
  "health",
  "sleep",
  "energy",
  "gratitude",
  "walk",
  "quiet",
  "progress",
  "weekend",
];

interface SeedEntry {
  id: string;
  entryDate: string;
  title: string | null;
  body: string;
  feeling: JournalFeeling | null;
  tags: string[];
  bodyPlain: string;
  wordCount: number;
  feelings: JournalFeeling[];
  feelingIntensity: number | null;
  energy: number | null;
  influences: JournalInfluence[];
  linkedGoalId: string | null;
  linkedHabitId: string | null;
  isStarred: boolean;
  isOneLine: boolean;
  isDraft: boolean;
  unlockAt: number | null;
  deletedAt: number | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

function buildBody(rng: () => number, targetWords: number): string {
  const sentences: string[] = [];
  let words = 0;
  let paragraphSentences = 0;
  const maxSentences = Math.max(1, Math.ceil(targetWords / 8) + 4);
  for (let i = 0; i < maxSentences && words < targetWords; i += 1) {
    const sentence = pick(rng, SENTENCES);
    sentences.push(sentence);
    words += countWords(sentence);
    paragraphSentences += 1;
    if (paragraphSentences >= 4 + Math.floor(rng() * 3)) {
      sentences.push("");
      paragraphSentences = 0;
    }
  }
  if (sentences[sentences.length - 1] === "") sentences.pop();
  let body = sentences.join(" ").replace(/ \n /g, "\n\n");
  body = body.replace(/ \n\n /g, "\n\n").replace(/\n\n /g, "\n\n");
  // Occasionally exercise the Markdown-to-plain derivation path.
  if (rng() < 0.12) body = `**Entry**\n\n${body}`;
  return body.trim();
}

function buildEntry(params: {
  rng: () => number;
  entryDate: string;
  createdHour?: number;
  targetWords: number;
  oneLine: boolean;
  locked?: boolean;
  goalIds: string[];
  habitIds: string[];
}): SeedEntry {
  const { rng, entryDate, oneLine, goalIds, habitIds } = params;
  let body: string;
  if (oneLine) {
    body = pick(rng, ONE_LINE_SENTENCES);
  } else if (params.locked) {
    body = [
      "Dear future me,",
      "",
      "I hope you are still making room for the things that matter, and that you have been gentle with yourself on the harder days.",
      "Remember how much can change in a season when you keep taking small, honest steps.",
      "Take a breath, look around, and notice what is good right now.",
    ].join("\n");
  } else {
    body = buildBody(rng, params.targetWords);
  }
  const bodyPlain = stripMarkdownToPlain(body);
  const wordCount = countWords(bodyPlain);

  const feelingsCount = oneLine ? 1 : rng() < 0.18 ? 0 : rng() < 0.55 ? 1 : 2;
  const feelings = shuffle(rng, JOURNAL_FEELINGS).slice(0, feelingsCount);
  const feelingIntensity = feelings.length > 0 ? 1 + Math.floor(rng() * 5) : null;
  const energy = rng() < 0.12 ? null : 1 + Math.floor(rng() * 5);
  const influenceCount = Math.floor(rng() * 4);
  const influences = shuffle(rng, JOURNAL_INFLUENCES).slice(0, influenceCount);
  const tagCount = 1 + Math.floor(rng() * 4);
  const tags = normalizeJournalTags(shuffle(rng, TAG_POOL).slice(0, tagCount));
  const titleRoll = rng();
  const title =
    titleRoll < 0.58
      ? null
      : titleRoll < 0.85
        ? deriveJournalTitle(null, bodyPlain, entryDate)
        : pick(rng, TITLE_POOL);

  const createdHour = params.createdHour ?? 18 + Math.floor(rng() * 6);
  const createdAt = dateKeyToUtcMs(entryDate, createdHour) + Math.floor(rng() * 3_600_000);
  const updatedAt = createdAt + Math.floor(rng() * 3_600_000);

  return {
    id: ulid(),
    entryDate,
    title,
    body,
    feeling: feelings[0] ?? null,
    tags,
    bodyPlain,
    wordCount,
    feelings,
    feelingIntensity,
    energy,
    influences,
    linkedGoalId: goalIds.length > 0 && rng() < 0.05 ? pick(rng, goalIds) : null,
    linkedHabitId: habitIds.length > 0 && rng() < 0.08 ? pick(rng, habitIds) : null,
    isStarred: !oneLine && rng() < 0.15,
    isOneLine: oneLine,
    isDraft: false,
    unlockAt: params.locked ? Date.now() + (30 + Math.floor(rng() * 60)) * DAY_MS : null,
    deletedAt: null,
    version: rng() < 0.1 ? 2 + Math.floor(rng() * 3) : 1,
    createdAt,
    updatedAt,
  };
}

function targetWordsFor(rng: () => number, oneLine: boolean): number {
  if (oneLine) return 8;
  const roll = rng();
  if (roll < 0.38) return 30 + Math.floor(rng() * 90);
  if (roll < 0.78) return 120 + Math.floor(rng() * 160);
  return 280 + Math.floor(rng() * 320);
}

const INSERT_SQL = `INSERT INTO journal_entries (
  id, user_id, entry_date, title, body, feeling, tags, source, source_week_start,
  created_at, updated_at, body_plain, word_count, feelings, feeling_intensity,
  energy, influences, linked_goal_id, linked_habit_id, is_starred, is_one_line,
  is_draft, unlock_at, deleted_at, version
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

function serialize(entry: SeedEntry, userId: string): Array<string | number | null> {
  return [
    entry.id,
    userId,
    entry.entryDate,
    entry.title,
    entry.body,
    entry.feeling,
    JSON.stringify(entry.tags),
    "manual",
    null,
    entry.createdAt,
    entry.updatedAt,
    entry.bodyPlain,
    entry.wordCount,
    JSON.stringify(entry.feelings),
    entry.feelingIntensity,
    entry.energy,
    JSON.stringify(entry.influences),
    entry.linkedGoalId,
    entry.linkedHabitId,
    entry.isStarred ? 1 : 0,
    entry.isOneLine ? 1 : 0,
    entry.isDraft ? 1 : 0,
    entry.unlockAt,
    entry.deletedAt,
    entry.version,
  ];
}

async function main(): Promise<void> {
  const client = createClient({
    url: databaseUrl,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  });

  try {
    const userResult = explicitUserId
      ? await client.execute({
          sql: "SELECT id FROM users WHERE id = ? LIMIT 1",
          args: [explicitUserId],
        })
      : await client.execute({
          sql: "SELECT id FROM users WHERE lower(email) = lower(?) LIMIT 1",
          args: [email!],
        });
    const userRow = userResult.rows[0];
    if (!userRow) fail("User not found for the supplied --email / --user-id.");
    const userId = String(userRow.id);

    const columns = await client.execute("PRAGMA table_info('journal_entries')");
    const columnNames = new Set(columns.rows.map((row) => String(row.name)));
    for (const required of [
      "body_plain",
      "word_count",
      "feelings",
      "feeling_intensity",
      "energy",
      "influences",
      "linked_goal_id",
      "linked_habit_id",
      "is_starred",
      "is_one_line",
      "is_draft",
      "unlock_at",
      "deleted_at",
      "version",
    ]) {
      if (!columnNames.has(required)) {
        fail(`Missing journal_entries.${required}. Run migrations (pnpm db:migrate) first.`);
      }
    }

    const [goalResult, habitResult] = await Promise.all([
      client.execute({ sql: "SELECT id FROM goals WHERE user_id = ?", args: [userId] }),
      client.execute({ sql: "SELECT id FROM habits WHERE user_id = ?", args: [userId] }),
    ]);
    const goalIds = goalResult.rows.map((row) => String(row.id));
    const habitIds = habitResult.rows.map((row) => String(row.id));

    const rng = mulberry32(hashString(userId) ^ 0x5eed1234);
    const today = localDateKey(new Date());
    const dayIndexes = shuffle(
      rng,
      Array.from({ length: 365 }, (_, index) => index)
    );
    const oneLineDays = new Set(dayIndexes.slice(0, 8));
    const multiEntryDays = new Set(dayIndexes.slice(8, 13));

    const entries: SeedEntry[] = [];
    for (let index = 0; index < 365; index += 1) {
      const entryDate = addDaysKey(today, index - 364);
      const oneLine = oneLineDays.has(index);
      const targetWords = targetWordsFor(rng, oneLine);
      entries.push(
        buildEntry({
          rng,
          entryDate,
          targetWords,
          oneLine,
          goalIds,
          habitIds,
        })
      );
      if (!oneLine && multiEntryDays.has(index)) {
        entries.push(
          buildEntry({
            rng,
            entryDate,
            createdHour: 21 + Math.floor(rng() * 2),
            targetWords: 40 + Math.floor(rng() * 80),
            oneLine: false,
            goalIds,
            habitIds,
          })
        );
      }
    }

    // Two locked future letters.
    for (const offset of [21, 90]) {
      const entryDate = addDaysKey(today, offset);
      entries.push(
        buildEntry({
          rng,
          entryDate,
          targetWords: 90,
          oneLine: false,
          locked: true,
          goalIds,
          habitIds,
        })
      );
    }

    const tx = await client.transaction("write");
    try {
      for (const entry of entries) {
        await tx.execute({ sql: INSERT_SQL, args: serialize(entry, userId) });
      }
      await tx.commit();
    } catch (error) {
      try {
        await tx.rollback();
      } catch {
        // ignore rollback failure
      }
      throw error;
    } finally {
      tx.close();
    }

    console.log(
      `[seed-journal-year] Inserted ${entries.length} entries across 365 days (plus 2 locked future letters).`
    );
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error(
    `[seed-journal-year] Failed: ${error instanceof Error ? error.message : "unknown error"}`
  );
  process.exitCode = 1;
});
