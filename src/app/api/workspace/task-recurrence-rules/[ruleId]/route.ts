import { updateTaskRecurrenceRuleSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { taskRepository } from "@/server/dal/task-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ ruleId: string }>;
}

export async function GET(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { ruleId } = await context.params;
    const rule = await taskRepository.getRule(user.id, ruleId);
    return Response.json({ rule });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { ruleId } = await context.params;
    const input = await readJson(request, updateTaskRecurrenceRuleSchema);
    const result = await taskRepository.updateRule(user.id, ruleId, input);
    return Response.json(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { ruleId } = await context.params;
    const result = await taskRepository.endRule(user.id, ruleId);
    return Response.json(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
