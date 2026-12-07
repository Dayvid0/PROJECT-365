import { updateJournalEntrySchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ id: string }> }

export async function GET(_request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const { id } = await context.params;
    return Response.json({ entry: await journalRepository.get(user.id, id) });
  } catch (error) { return routeErrorResponse(error); }
}

export async function PATCH(request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const { id } = await context.params;
    const patch = await readJson(request, updateJournalEntrySchema);
    return Response.json({ entry: await journalRepository.update(user.id, id, patch) });
  } catch (error) { return routeErrorResponse(error); }
}

export async function DELETE(_request: Request, context: Ctx) {
  try {
    const { user } = await requireSession();
    const { id } = await context.params;
    await journalRepository.delete(user.id, id);
    return Response.json({ ok: true });
  } catch (error) { return routeErrorResponse(error); }
}
