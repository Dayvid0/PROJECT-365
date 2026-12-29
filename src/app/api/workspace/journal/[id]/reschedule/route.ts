import { NextResponse } from "next/server";
import { rescheduleJournalLetterSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const { id } = await context.params;
    const input = await readJson(request, rescheduleJournalLetterSchema);
    const letter = await journalRepository.rescheduleSealedLetter(
      user.id,
      id,
      input.unlockAt,
    );
    const response = NextResponse.json({ letter });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
