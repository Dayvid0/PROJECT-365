import { createFocusSessionSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { focusRepository } from "@/server/dal/focus-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    const [sessions, active, summary] = await Promise.all([
      focusRepository.list(user.id),
      focusRepository.getActive(user.id),
      focusRepository.summary(user.id),
    ]);
    return Response.json({ sessions, active, summary });
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, createFocusSessionSchema);
    return Response.json({ session: await focusRepository.start(user.id, input) }, { status: 201 });
  } catch (error) { return routeErrorResponse(error); }
}
