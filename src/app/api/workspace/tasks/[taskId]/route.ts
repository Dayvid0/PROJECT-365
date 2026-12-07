import { updateTaskSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { taskRepository } from "@/server/dal/task-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ taskId: string }>;
}

export async function GET(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { taskId } = await context.params;
    const task = await taskRepository.get(user.id, taskId);
    return Response.json({ task });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { taskId } = await context.params;
    const input = await readJson(request, updateTaskSchema);
    const task = await taskRepository.update(user.id, taskId, input);
    return Response.json({ task });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { taskId } = await context.params;
    const task = await taskRepository.archive(user.id, taskId);
    return Response.json({ task });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
