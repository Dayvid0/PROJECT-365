import { z } from "zod";
import { scheduleExceptionSchema } from "@/domain/validation";
import { requireLiveSession, requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ exceptions: await workspaceRepository.listExceptions(user.id) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const body = await readJson(
      request,
      z.object({
        habitId: z.string().min(1),
        exception: scheduleExceptionSchema,
        clearBareMisses: z.boolean().optional(),
      })
    );
    const exception = await workspaceRepository.createException(
      user.id,
      body.habitId,
      body.exception,
      body.clearBareMisses
    );
    return Response.json({ exception }, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { id } = z
      .object({ id: z.string().min(1) })
      .parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    await workspaceRepository.deleteException(user.id, id);
    return Response.json({ deleted: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
