import { NextResponse } from "next/server";
import {
  JOURNAL_FEELINGS,
  JOURNAL_INFLUENCES,
  type JournalArchiveFilters,
  type JournalFeeling,
  type JournalInfluence,
} from "@/domain/journal";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

function parseBoolean(value: string | null): boolean | undefined {
  if (value === null) return undefined;
  if (value === "1" || value.toLowerCase() === "true") return true;
  if (value === "0" || value.toLowerCase() === "false") return false;
  return undefined;
}

function splitValues(values: string[]): string[] {
  return values
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const url = new URL(request.url);
    const filters: JournalArchiveFilters = {
      month: url.searchParams.get("month") ?? undefined,
      date: url.searchParams.get("date") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      starred: parseBoolean(url.searchParams.get("starred")),
      includeLocked: parseBoolean(url.searchParams.get("includeLocked")),
      trash: parseBoolean(url.searchParams.get("trash")) ?? false,
      cursor: url.searchParams.get("cursor") ?? undefined,
    };
    const rawFeelings = splitValues([
      ...url.searchParams.getAll("feelings"),
      ...url.searchParams.getAll("feeling"),
    ]);
    const validFeelings = new Set<string>(JOURNAL_FEELINGS);
    const feelings = rawFeelings.filter((value): value is JournalFeeling =>
      validFeelings.has(value),
    );
    if (feelings.length) filters.feelings = feelings;

    const tags = splitValues([
      ...url.searchParams.getAll("tags"),
      ...url.searchParams.getAll("tag"),
    ]);
    if (tags.length) filters.tags = tags;

    const rawInfluences = splitValues([
      ...url.searchParams.getAll("influences"),
      ...url.searchParams.getAll("influence"),
    ]);
    const validInfluences = new Set<string>(JOURNAL_INFLUENCES);
    const influences = rawInfluences.filter((value): value is JournalInfluence =>
      validInfluences.has(value),
    );
    if (influences.length) filters.influences = influences;

    const rawLimit = url.searchParams.get("limit");
    if (rawLimit !== null) {
      const limit = Number(rawLimit);
      if (Number.isFinite(limit)) filters.limit = limit;
    }

    const result = await journalRepository.listArchive(user.id, filters);
    const response = NextResponse.json(result);
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
