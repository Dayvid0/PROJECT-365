import { NextResponse } from "next/server";
import { importWeeklyJournalSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const input = await readJson(request, importWeeklyJournalSchema);
    const response = NextResponse.json(
      { entry: await journalRepository.importFromWeeklyReview(user.id, input.weekStart) },
      { status: 201 },
    );
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
