import { createTaskRecurrenceRuleSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { taskRepository } from "@/server/dal/task-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ rules: await taskRepository.listRules(user.id) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, createTaskRecurrenceRuleSchema);
    const result = await taskRepository.createRule(user.id, input);
    return Response.json(result, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
