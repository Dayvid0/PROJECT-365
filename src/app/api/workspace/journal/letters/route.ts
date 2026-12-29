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
    const now = new Date();
    const [sealed, due] = await Promise.all([
      journalRepository.listSealedLetters(user.id, now),
      journalRepository.listDueLetters(user.id, now),
    ]);
    const response = NextResponse.json({ sealed, due });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
