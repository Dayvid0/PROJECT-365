import { requireSession } from "@/server/dal/auth-guard";
import { taskRepository } from "@/server/dal/task-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ taskId: string }>;
}

export async function GET(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { taskId } = await context.params;
    const events = await taskRepository.getEvents(user.id, taskId);
    return Response.json({ events });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
