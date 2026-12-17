import { NextResponse } from "next/server";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const url = new URL(request.url);
    const rawYear = url.searchParams.get("year");
    const parsedYear = rawYear ? Number(rawYear) : new Date().getFullYear();
    const year = Number.isFinite(parsedYear)
      ? Math.trunc(parsedYear)
      : new Date().getFullYear();
    const summary = await journalRepository.getYearSummary(user.id, year);
    const response = NextResponse.json({ summary });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
