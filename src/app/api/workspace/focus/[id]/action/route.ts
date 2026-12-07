import { focusSessionActionSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { focusRepository } from "@/server/dal/focus-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
interface Ctx { params: Promise<{ id: string }> }

export async function POST(request: Request, ctx: Ctx) {
  try {
    const { user } = await requireSession();
    const { id } = await ctx.params;
    const input = await readJson(request, focusSessionActionSchema);
    return Response.json({ session: await focusRepository.applyAction(user.id, id, input.action, input.note) });
  } catch (error) { return routeErrorResponse(error); }
}
