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
    const result = await journalRepository.exportEntries(user.id);
    const response = new NextResponse(result.content, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
        "X-Journal-Excluded-Locked-Count": String(result.excludedLockedCount),
        "X-Journal-Excluded-Sealed-Letters": encodeURIComponent(
          JSON.stringify(result.excludedSealedLetters),
        ),
      },
    });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
