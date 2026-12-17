import { NextResponse } from "next/server";
import { updateJournalEntrySchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ id: string }> }

export async function GET(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const { id } = await context.params;
    const url = new URL(request.url);
    const response = NextResponse.json(
      url.searchParams.get("details") === "1"
        ? await journalRepository.getWithDetails(user.id, id)
        : { entry: await journalRepository.get(user.id, id) },
    );
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function PATCH(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const { id } = await context.params;
    const patch = await readJson(request, updateJournalEntrySchema);
    const response = NextResponse.json({
      entry: await journalRepository.update(user.id, id, patch),
    });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function DELETE(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const { id } = await context.params;
    const url = new URL(request.url);
    if (url.searchParams.get("hard") === "1") {
      await journalRepository.hardDelete(user.id, id);
    } else {
      await journalRepository.delete(user.id, id);
    }
    const response = NextResponse.json({ ok: true });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
