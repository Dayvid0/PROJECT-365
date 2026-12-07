import { createTaskSchema, taskQuerySchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { taskRepository } from "@/server/dal/task-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const query = taskQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const result = await taskRepository.list(user.id, query);
    return Response.json(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, createTaskSchema);
    const task = await taskRepository.create(user.id, input);
    return Response.json({ task }, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
