import { NextResponse } from "next/server";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { journalRepository } from "@/server/dal/journal-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const { id } = await context.params;
    const url = new URL(request.url);
    const body = (await request.json().catch(() => null)) as { versionId?: unknown } | null;
    const versionId =
      (typeof body?.versionId === "string" && body.versionId.trim()) ||
      url.searchParams.get("versionId")?.trim() ||
      "";
    if (!versionId) throw new ValidationError("Version id is required.");
    const entry = await journalRepository.restoreVersion(user.id, id, versionId);
    const response = NextResponse.json({ entry });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
