import { z } from "zod";
import { createCalendarEventSchema, dateSchema } from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { eventRepository } from "@/server/dal/event-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  from: dateSchema,
  to: dateSchema,
  includeArchived: z.enum(["0", "1"]).optional(),
}).strict();

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const query = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const events = await eventRepository.listRange(user.id, { from: query.from, to: query.to }, { includeArchived: query.includeArchived === "1" });
    return Response.json({ events });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, createCalendarEventSchema);
    const event = await eventRepository.create(user.id, input);
    return Response.json({ event }, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
