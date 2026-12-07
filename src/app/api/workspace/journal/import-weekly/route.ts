import { importWeeklyJournalSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { journalRepository } from "@/server/dal/journal-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, importWeeklyJournalSchema);
    return Response.json({ entry: await journalRepository.importFromWeeklyReview(user.id, input.weekStart) }, { status: 201 });
  } catch (error) { return routeErrorResponse(error); }
}
