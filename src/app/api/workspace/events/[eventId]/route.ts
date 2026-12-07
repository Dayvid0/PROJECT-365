import { updateCalendarEventSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { eventRepository } from "@/server/dal/event-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ eventId: string }>;
}

export async function GET(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { eventId } = await context.params;
    const event = await eventRepository.get(user.id, eventId);
    return Response.json({ event });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { eventId } = await context.params;
    const input = await readJson(request, updateCalendarEventSchema);
    const event = await eventRepository.update(user.id, eventId, input);
    return Response.json({ event });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const { user } = await requireSession();
    const { eventId } = await context.params;
    const event = await eventRepository.archive(user.id, eventId);
    return Response.json({ event });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
