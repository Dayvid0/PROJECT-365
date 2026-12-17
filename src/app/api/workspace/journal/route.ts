import { NextResponse } from "next/server";
import { createJournalEntrySchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? undefined;
    const tag = url.searchParams.get("tag") ?? undefined;
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const response = NextResponse.json({
      entries: await journalRepository.list(user.id, { q, tag, from, to }),
    });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const input = await readJson(request, createJournalEntrySchema);
    const response = NextResponse.json(
      { entry: await journalRepository.create(user.id, input) },
      { status: 201 },
    );
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
